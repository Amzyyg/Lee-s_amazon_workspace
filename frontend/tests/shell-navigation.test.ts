// Modern SaaS ERP shell regression (offline, no browser, no DOM, no new dependency). SYNTHETIC values only.
// 1) The pure navGroups helpers agree with NAVIGATION (order, subgroup flattening, shared and detail routes).
// 2) The REAL TopBar / NavRail / PageFrame components are server-rendered (`vue/server-renderer`) with a
//    memory-history router and a fresh pinia: no request is made (onMounted hooks, where polling and project loading
//    start, do not run during SSR), so this proves markup contracts only - not visuals.
// 3) Raw-text layout contracts: the available-width container thresholds and the kept breakpoints.
import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import { createRenderer, createSSRApp, defineComponent, h, nextTick, ref, type Component } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createMemoryHistory, createRouter, type RouteRecordRaw, type Router } from 'vue-router'
import { NAVIGATION, isNavSubgroup } from '../src/config/navigation'
import { t } from '../src/i18n'
import { useOperationsProjects } from '../src/stores/operationsProjects'
import { useShellStore } from '../src/stores/shell'
import NavRail from '../src/components/shell/NavRail.vue'
import TopBar from '../src/components/shell/TopBar.vue'
import PageFrame from '../src/components/layout/PageFrame.vue'
import { groupItems, groupOfNavRoute, itemOfNavRoute, navRouteOf } from '../src/components/shell/navGroups'
import PageTabs from '../src/components/shell/PageTabs.vue'
import { parseThemeMode, resolveTheme, setThemeMode, useTheme } from '../src/composables/useTheme'
import { MAX_PAGE_TABS, usePageTabsStore } from '../src/stores/pageTabs'

const Stub = defineComponent({ render: () => h('div') })

/** Every NAVIGATION route plus the detail / not-found records the shell must understand (names as in router/index.ts). */
function testRoutes(): RouteRecordRaw[] {
  const records: RouteRecordRaw[] = []
  for (const group of NAVIGATION) {
    for (const item of groupItems(group)) {
      if (records.some((record) => record.name === item.routeName)) continue
      if (item.routeName === 'operations') {
        records.push({ path: '/operations/:projectId?/:siteCode?/:moduleKey?', name: 'operations', component: Stub, meta: { titleKey: 'ops.title' } })
      } else {
        records.push({ path: `/${item.routeName}`, name: item.routeName, component: Stub, meta: { titleKey: item.labelKey } })
      }
    }
  }
  records.push({
    path: '/advertising/campaigns/:marketId/:campaignId',
    name: 'adv-campaign-detail',
    component: Stub,
    meta: { titleKey: 'detail.title', navRoute: 'adv-campaigns' },
  })
  records.push({ path: '/:pathMatch(.*)*', name: 'not-found', component: Stub, meta: { titleKey: 'notFound.title' } })
  return records
}

let pinia: Pinia

async function render(component: Component, props: Record<string, unknown>, path: string): Promise<string> {
  const router: Router = createRouter({ history: createMemoryHistory(), routes: testRoutes() })
  await router.push(path)
  await router.isReady()
  const app = createSSRApp({ render: () => h(component, props) })
  app.use(router)
  app.use(pinia)
  return renderToString(app)
}

const count = (html: string, pattern: RegExp): number => (html.match(pattern) ?? []).length
const escapeHtml = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
/** Every opening <a ...> tag whose attributes contain `href="<href>"` (attribute order is renderer-defined). */
const anchors = (html: string, href: string): string[] => (html.match(/<a\b[^>]*>/g) ?? []).filter((tag) => tag.includes(`href="${href}"`))
const TOPBAR_PROPS = { mobile: false, collapsed: false, navOpen: false }

beforeEach(() => {
  pinia = createPinia()
  setActivePinia(pinia)
})

describe('navGroups helpers (pure)', () => {
  it('flattens subgroup items in config order and keeps every group', () => {
    const settings = NAVIGATION.find((group) => group.labelKey === 'nav.group.settings')
    assert.ok(settings)
    assert.deepEqual(groupItems(settings).map((item) => item.routeName), ['data', 'mcp', 'collection', 'mcp-credentials', 'mcp-activity', 'model-settings'])
    const all = NAVIGATION.flatMap((group) => group.entries.flatMap((entry) => (isNavSubgroup(entry) ? entry.items : [entry])))
    assert.deepEqual(NAVIGATION.flatMap((group) => groupItems(group)).map((item) => item.routeName), all.map((item) => item.routeName))
  })

  it('maps every nav route to its own group and item', () => {
    for (const group of NAVIGATION) {
      for (const item of groupItems(group)) {
        assert.equal(groupOfNavRoute(item.routeName, NAVIGATION, group.labelKey)?.labelKey, group.labelKey, item.routeName)
        assert.equal(itemOfNavRoute(item.routeName)?.routeName, item.routeName)
      }
    }
  })

  it('uses meta.navRoute for detail routes and returns null for unknown routes', () => {
    assert.equal(navRouteOf('adv-campaign-detail', 'adv-campaigns'), 'adv-campaigns')
    assert.equal(navRouteOf('sales', undefined), 'sales')
    assert.equal(groupOfNavRoute(navRouteOf('adv-campaign-detail', 'adv-campaigns'))?.labelKey, 'nav.group.operations')
    assert.equal(groupOfNavRoute('not-found'), null)
    assert.equal(itemOfNavRoute(null), null)
  })

  it('restores the original five groups plus Tools before Settings, their labels and entry order (anomalies is a legitimate shortcut in two groups)', () => {
    assert.deepEqual(NAVIGATION.map((group) => group.labelKey), ['nav.group.overview', 'nav.group.operations', 'nav.group.goals', 'nav.group.catalog', 'nav.group.tools', 'nav.group.settings'])
    assert.deepEqual(NAVIGATION.map((group) => t(group.labelKey)), ['总览', '运营仓', '目标管理', '基础资料', '小工具', '设置'])
    assert.deepEqual(NAVIGATION.map((group) => groupItems(group).map((item) => item.routeName)), [
      // The Amazon-reference redesign added the product workspace (/overview/products) between Overview and Anomalies.
      ['overview', 'products', 'overview-anomalies'],
      ['operations', 'sales', 'sales-order-time', 'adv-campaigns', 'domestic-inventory', 'fba-inventory', 'inventory-aging', 'fba-transit', 'daily-review', 'business-diagnostics', 'business-analysis', 'business-agent', 'category-research', 'product-research', 'voc-analysis', 'overview-anomalies', 'promotion-calendar', 'amazon-monitor', 'product-reviews'],
      ['performance-goals'],
      ['listings', 'shops', 'sales-personnel'],
      ['tools-word-repeater'],
      ['data', 'mcp', 'collection', 'mcp-credentials', 'mcp-activity', 'model-settings'],
    ])
    const routes = NAVIGATION.flatMap((group) => groupItems(group).map((item) => item.routeName))
    assert.deepEqual([...new Set(routes.filter((name, at) => routes.indexOf(name) !== at))], ['overview-anomalies'], 'the anomaly shortcut is the only duplicated route')
    assert.deepEqual(routes.filter((name) => name.includes('agent')), ['business-agent'], 'the workbench rail has exactly one Agent entry, the business Agent')
    const operations = NAVIGATION[1]!
    assert.deepEqual(operations.entries.filter(isNavSubgroup).map((entry) => entry.labelKey), ['nav.salesGroup', 'nav.group.inventory'], 'sales and inventory are nested inside the operations group')
    assert.equal(t('nav.salesGroup'), '销售')
    assert.equal(t('nav.orderTime'), '出单时间分布')
    assert.equal(groupOfNavRoute('sales-order-time')?.labelKey, 'nav.group.operations')
    assert.equal(itemOfNavRoute('sales-order-time')?.labelKey, 'nav.orderTime')
    const settings = NAVIGATION[5]!
    assert.deepEqual(settings.entries.filter(isNavSubgroup).map((entry) => entry.labelKey), ['nav.group.platform', 'nav.group.mcpServices'])
  })

  it('honours preferred groups for the shared anomaly route and uses the first group for direct URLs', () => {
    assert.equal(groupOfNavRoute('overview-anomalies')?.labelKey, 'nav.group.overview')
    assert.equal(groupOfNavRoute('overview-anomalies', NAVIGATION, 'nav.group.operations')?.labelKey, 'nav.group.operations')
    assert.equal(groupOfNavRoute('overview-anomalies', NAVIGATION, 'nav.group.catalog')?.labelKey, 'nav.group.overview', 'a preference without that route is ignored')
    assert.equal(groupOfNavRoute('sales', NAVIGATION, 'nav.group.overview')?.labelKey, 'nav.group.operations')
  })
})

describe('TopBar (SSR)', () => {
  it('keeps the full brand with its destination and exactly one collection pill', async () => {
    const html = await render(TopBar, TOPBAR_PROPS, '/overview')
    assert.ok(html.includes(escapeHtml(t('app.name'))), 'full brand text')
    assert.match(html, /<a[^>]*href="\/"[^>]*class="topbar__brand"/)
    assert.equal(count(html, /class="pill\b/g), 1, 'one CollectionStatusPill instance')
    assert.match(html, /<a[^>]*href="\/collection"[^>]*class="pill\b/)
    assert.equal(count(html, /class="topbar__toggle"/g), 1, 'desktop: the rail collapse toggle lives in the top bar (the dock is gone)')
    assert.equal(count(html, /id="topbar-page-tools"/g), 1, 'one target for the existing page navigation')
  })

  it('shows the group label and current page title without duplicating sibling page links', async () => {
    for (const name of ['overview', 'overview-anomalies', 'product-reviews', 'fba-inventory']) {
      const html = await render(TopBar, TOPBAR_PROPS, `/${name}`)
      const group = groupOfNavRoute(name)!
      const item = itemOfNavRoute(name)!
      assert.equal(count(html, /class="topbar__group"/g), 1)
      assert.ok(html.includes(escapeHtml(t(group.labelKey))))
      assert.doesNotMatch(html, /topbar__pages/)
      assert.equal(count(html, /aria-current="page"/g), 1)
      assert.match(html, new RegExp(`<span[^>]*class="topbar__current"[^>]*aria-current="page"[^>]*>${escapeHtml(t(item.labelKey))}</span>`), name)
    }
  })

  it('shows a single-page group as its label plus the current page text, and the clicked anomaly group', async () => {
    const goals = await render(TopBar, TOPBAR_PROPS, '/performance-goals')
    assert.ok(goals.includes(escapeHtml(t('nav.group.goals'))))
    assert.doesNotMatch(goals, /topbar__pages/)
    assert.match(goals, /<span class="topbar__current" aria-current="page"/)
    assert.equal(anchors(goals, '/performance-goals').length, 0, 'current page is text, not a redundant link')
    useShellStore().navGroupKey = 'nav.group.operations'
    const ops = await render(TopBar, TOPBAR_PROPS, '/overview-anomalies')
    assert.ok(ops.includes(`>${escapeHtml(t('nav.group.operations'))}</span>`))
    assert.match(ops, new RegExp(`<span[^>]*class="topbar__current"[^>]*aria-current="page"[^>]*>${escapeHtml(t('nav.anomalies'))}</span>`))
    assert.equal(count(ops, /aria-current="page"/g), 1)
  })

  it('shows a detail route as parent link plus its own title', async () => {
    const html = await render(TopBar, TOPBAR_PROPS, '/advertising/campaigns/SYN-M/SYN-C')
    const parent = anchors(html, '/adv-campaigns').filter((tag) => /class="[^"]*\btopbar__parent\b/.test(tag))
    assert.equal(parent.length, 1)
    assert.ok(parent[0]!.includes('topbar__parent'))
    assert.ok(!parent[0]!.includes('aria-current="page"'))
    assert.ok(html.includes(escapeHtml(t('detail.title'))))
    assert.equal(count(html, /aria-current="page"/g), 1, 'only the detail title is the current page')
  })

  it('leaves project and site selection in the operations page header instead of duplicating the scope in the topbar', async () => {
    useOperationsProjects().$patch((state) => {
      ;(state as { options: unknown }).options = { projects: [{ projectId: 'SYN-P1', name: 'SYN 项目', sites: [{ siteCode: 'UK' }] }] }
    })
    const html = await render(TopBar, TOPBAR_PROPS, '/operations/SYN-P1/UK')
    assert.equal(count(html, /class="topbar__scope"/g), 0)
    assert.ok(html.includes(escapeHtml(t('ops.title'))), 'the operations route remains in navigation')
  })

  it('renders the mobile drawer toggle with its expanded state', async () => {
    const html = await render(TopBar, { mobile: true, collapsed: false, navOpen: true }, '/sales')
    assert.match(html, /class="topbar__toggle"[^>]*aria-label="[^"]+"[^>]*aria-expanded="true"/)
  })

  it('renders the desktop toggle: label and expanded state follow the collapsed flag and it controls the rail', async () => {
    const toggle = (html: string): string => (html.match(/<button\b[^>]*class="topbar__toggle"[^>]*>/) ?? [''])[0]!
    const open = toggle(await render(TopBar, { ...TOPBAR_PROPS, controls: 'SYN-RAIL' }, '/sales'))
    assert.ok(open.includes(`aria-label="${escapeHtml(t('shell.collapseNav'))}"`) && open.includes('aria-expanded="true"') && open.includes('aria-controls="SYN-RAIL"'))
    const closed = toggle(await render(TopBar, { ...TOPBAR_PROPS, collapsed: true, controls: 'SYN-RAIL' }, '/sales'))
    assert.ok(closed.includes(`aria-label="${escapeHtml(t('shell.expandNav'))}"`) && closed.includes('aria-expanded="false"'))
    const mobile = toggle(await render(TopBar, { mobile: true, collapsed: false, navOpen: false, controls: 'SYN-RAIL' }, '/sales'))
    assert.ok(mobile.includes(`aria-label="${escapeHtml(t('shell.openNav'))}"`) && mobile.includes('aria-expanded="false"') && !mobile.includes('aria-controls'))
  })
})


describe('NavRail section panel (SSR)', () => {
  it('shows one group, named after it, and the full tree without a group key', async () => {
    const panel = await render(NavRail, { collapsed: false, groupKey: 'nav.group.operations', variant: 'tree' }, '/fba-transit')
    assert.match(panel, new RegExp(`<nav class="rail"[^>]*aria-label="${escapeHtml(t('nav.group.operations'))}"`))
    assert.ok(anchors(panel, '/fba-transit')[0]?.includes('aria-current="page"'), 'current page marked')
    assert.ok(!panel.includes('href="/shops"'), 'other groups are not in the panel')
    const tree = await render(NavRail, { collapsed: false, variant: 'tree' }, '/fba-transit')
    assert.match(tree, new RegExp(`<nav class="rail"[^>]*aria-label="${escapeHtml(t('shell.navigation'))}"`))
    for (const group of NAVIGATION) for (const item of groupItems(group)) {
      const href = item.routeName === 'operations' ? '/operations' : `/${item.routeName}`
      assert.ok(tree.includes(`href="${href}"`), `mobile tree keeps ${item.routeName}`)
    }
  })
})

describe('NavRail as the single compact rail (SSR)', () => {
  const items = NAVIGATION.flatMap((group) => groupItems(group))
  const hrefOf = (routeName: string): string => (routeName === 'operations' ? '/operations' : `/${routeName}`)
  const railLinks = (html: string): string[] => (html.match(/<a\b[^>]*>/g) ?? []).filter((tag) => /class="[^"]*\brail__item\b/.test(tag)).map((tag) => /href="([^"]+)"/.exec(tag)![1]!)

  it('keeps the configured links in order, with Products then Anomalies after Overview, and a heading for every group', async () => {
    const html = await render(NavRail, { collapsed: false }, '/overview')
    assert.deepEqual(railLinks(html), items.map((item) => hrefOf(item.routeName)))
    assert.deepEqual(railLinks(html).slice(0, 3), ['/overview', '/products', '/overview-anomalies'])
    for (const group of NAVIGATION) assert.ok(html.includes(`aria-label="${escapeHtml(t(group.labelKey))}"`), group.labelKey)
  })

  it('marks the active page and the parent of a detail route, and nothing else', async () => {
    const anomalies = await render(NavRail, { collapsed: false }, '/overview-anomalies')
    assert.equal(count(anomalies, /aria-current="page"/g), 1)
    assert.ok(anchors(anomalies, '/overview-anomalies')[0]!.includes('aria-current="page"'))
    assert.ok(!anchors(anomalies, '/overview')[0]!.includes('aria-current'))
    const detail = await render(NavRail, { collapsed: false }, '/advertising/campaigns/SYN-M/SYN-C')
    assert.equal(count(detail, /aria-current="page"/g), 1)
    assert.ok(anchors(detail, '/adv-campaigns')[0]!.includes('aria-current="page"'))
  })

  it('keeps Data and services > MCP services as a nested level with both pages', async () => {
    const html = await render(NavRail, { collapsed: false }, '/mcp-credentials')
    const sub = html.indexOf(`aria-label="${escapeHtml(t('nav.group.mcpServices'))}"`)
    assert.ok(sub > html.indexOf(`aria-label="${escapeHtml(t('nav.group.platform'))}"`), 'nested inside Data and services')
    assert.ok(html.indexOf('href="/mcp-credentials"') > sub && html.indexOf('href="/mcp-activity"') > sub)
    assert.ok(html.includes(`aria-label="${escapeHtml(t('nav.group.mcpServices'))}"`))
  })

  it('compacts to an icon-only rail that keeps accessible names, hover titles and the group landmarks', async () => {
    const html = await render(NavRail, { collapsed: true }, '/sales')
    assert.ok(html.includes('class="nbar nbar--compact"'))
    assert.equal(count(html, /class="nbar__label yfn-sr-only"/g), NAVIGATION.length, 'every group label stays in the DOM for assistive technology')
    const buttons = html.match(/<button\b[^>]*>/g) ?? []
    for (const group of NAVIGATION) {
      assert.ok(buttons.some((tag) => tag.includes(`title="${escapeHtml(t(group.labelKey))}"`)), group.labelKey)
      assert.ok(html.includes(`aria-label="${escapeHtml(t(group.labelKey))}"`))
    }
    for (const item of items) assert.ok(anchors(html, hrefOf(item.routeName))[0]!.includes(`title="${escapeHtml(t(item.labelKey))}"`), item.routeName)
    assert.equal(railLinks(html).length, items.length)
  })

  it('lists the dynamic operations projects under the dashboard item of the operations flyout', async () => {
    useOperationsProjects().$patch((state) => {
      ;(state as { options: unknown }).options = {
        projects: [
          { projectId: 'SYN-P1', name: 'SYN 项目', sites: [{ siteCode: 'UK' }] },
          { projectId: 'SYN-P2', name: 'SYN 项目二', sites: [] },
        ],
      }
    })
    const open = await render(NavRail, { collapsed: false }, '/operations/SYN-P1/UK')
    assert.equal(count(open, /class="[^"]*\brail__sub-item\b/g), 2)
    assert.ok(open.indexOf('href="/operations/SYN-P1"') > open.indexOf('href="/operations"'), 'children follow the dashboard item')
    assert.ok(anchors(open, '/operations/SYN-P1')[0]!.includes('aria-current="true"'))
    assert.ok(!anchors(open, '/operations/SYN-P2')[0]!.includes('aria-current'))
    const compact = await render(NavRail, { collapsed: true }, '/operations/SYN-P1/UK')
    assert.equal(count(compact, /class="[^"]*\brail__sub-item\b/g), 2, 'the compact rail changes only the group buttons; the flyout keeps the project list')
  })

  it('opens the current branch and renders a named disclosure for every group and subgroup', async () => {
    const html = await render(NavRail, { collapsed: false, variant: 'tree' }, '/fba-inventory')
    const buttons = html.match(/<button\b[^>]*>/g) ?? []
    const branches = NAVIGATION.flatMap((group) => [group, ...group.entries.filter(isNavSubgroup)])
    for (const branch of branches) {
      const button = buttons.find((tag) => tag.includes(`title="${escapeHtml(t(branch.labelKey))}"`))!
      assert.ok(button, branch.labelKey)
      const open = branch.labelKey === 'nav.group.operations' || branch.labelKey === 'nav.group.inventory'
      assert.ok(button.includes(`aria-expanded="${open}"`), branch.labelKey)
      const id = /aria-controls="([^"]+)"/.exec(button)![1]!
      const panel = (html.match(/<div\b[^>]*>/g) ?? []).find((tag) => tag.includes(`id="${id}"`))!
      assert.ok(panel, `controlled panel: ${branch.labelKey}`)
      assert.equal(panel.includes('display:none'), !open, branch.labelKey)
    }
  })

  it('opens both ancestors and marks the active link for the nested sales order-time route', async () => {
    const html = await render(NavRail, { collapsed: false, variant: 'tree' }, '/sales-order-time')
    const links = anchors(html, '/sales-order-time')
    assert.equal(links.length, 1)
    assert.ok(links[0]!.includes('aria-current="page"'))
    assert.equal(count(html, /aria-current="page"/g), 1)
    assert.ok(html.includes(`aria-label="${escapeHtml(t('nav.salesGroup'))}"`))
    const buttons = html.match(/<button\b[^>]*>/g) ?? []
    for (const key of ['nav.group.operations', 'nav.salesGroup'] as const) {
      const button = buttons.find((tag) => tag.includes(`title="${escapeHtml(t(key))}"`))!
      assert.ok(button && button.includes('aria-expanded="true"'), key)
      const id = /aria-controls="([^"]+)"/.exec(button)![1]!
      const panel = (html.match(/<div\b[^>]*>/g) ?? []).find((tag) => tag.includes(`id="${id}"`))!
      assert.ok(panel && !panel.includes('display:none'), `expanded panel: ${key}`)
    }
    const inventoryBtn = buttons.find((tag) => tag.includes(`title="${escapeHtml(t('nav.group.inventory'))}"`))!
    assert.ok(inventoryBtn && inventoryBtn.includes('aria-expanded="false"'), 'sibling subgroup stays closed')
  })

  it('shares the clicked anomaly group between rail highlight and top bar', async () => {
    useShellStore().navGroupKey = 'nav.group.operations'
    const html = await render(NavRail, { collapsed: false }, '/overview-anomalies')
    const links = anchors(html, '/overview-anomalies')
    assert.equal(links.length, 2)
    assert.ok(!links[0]!.includes('aria-current'))
    assert.ok(links[1]!.includes('aria-current="page"'))
    assert.equal(count(html, /aria-current="page"/g), 1)
    const top = await render(TopBar, TOPBAR_PROPS, '/overview-anomalies')
    assert.ok(top.includes(`>${escapeHtml(t('nav.group.operations'))}</span>`))
    assert.match(top, new RegExp(`<span[^>]*class="topbar__current"[^>]*aria-current="page"[^>]*>${escapeHtml(t('nav.anomalies'))}</span>`))
  })

  it('uses the first (Overview) group for a direct anomaly URL', async () => {
    const html = await render(NavRail, { collapsed: false }, '/overview-anomalies')
    const links = anchors(html, '/overview-anomalies')
    assert.equal(links.length, 2)
    assert.ok(links[0]!.includes('aria-current="page"') && !links[1]!.includes('aria-current'))
    const top = await render(TopBar, TOPBAR_PROPS, '/overview-anomalies')
    assert.ok(top.includes(`>${escapeHtml(t('nav.group.overview'))}</span>`))
  })
})

describe('NavRail disclosure events (DOM-free client renderer)', () => {
  it('toggles all branches independently, keeps icon-mode controls and reveals route ancestors', async (context) => {
    context.mock.method(useOperationsProjects(), 'ensureLoaded', async () => {})
    interface Node {
      tag: string
      props: Record<string, unknown>
      style: { display: string }
      children: Node[]
      parent: Node | null
    }
    const node = (tag: string): Node => ({ tag, props: {}, style: { display: '' }, children: [], parent: null })
    const host = createRenderer<Node, Node>({
      createElement: node, createText: () => node('#text'), createComment: () => node('#comment'),
      insertStaticContent: () => [node('#static'), node('#static')],
      setText: () => {}, setElementText: () => {}, setScopeId: () => {},
      patchProp: (el, key, _previous, value) => { el.props[key] = value },
      parentNode: (el) => el.parent,
      nextSibling: (el) => el.parent?.children[el.parent.children.indexOf(el) + 1] ?? null,
      insert: (el, parent, anchor) => {
        el.parent = parent
        const at = anchor ? parent.children.indexOf(anchor) : -1
        if (at >= 0) parent.children.splice(at, 0, el)
        else parent.children.push(el)
      },
      remove: (el) => {
        if (el.parent) el.parent.children.splice(el.parent.children.indexOf(el), 1)
        el.parent = null
      },
    })
    const all = (el: Node): Node[] => [el, ...el.children.flatMap(all)]
    const root = node('root')
    const collapsed = ref(false)
    let navigations = 0
    const router = createRouter({ history: createMemoryHistory(), routes: testRoutes() })
    await router.push('/fba-inventory')
    const app = host.createApp({ render: () => h(NavRail, { collapsed: collapsed.value, variant: 'tree', onNavigate: () => { navigations++ } }) })
    app.use(router).use(pinia)
    app.mount(root)
    try {
      const buttons = all(root).filter((el) => el.tag === 'button' && el.props['aria-controls'])
      assert.equal(buttons.length, 11, 'six groups, four subgroups and the project list')
      for (const button of buttons) {
        const initial = button.props['aria-expanded']
        const panel = all(root).find((el) => el.props.id === button.props['aria-controls'])!
        const before = { ...useShellStore().expandedNavKeys }
        ;(button.props.onClick as () => void)()
        await nextTick()
        assert.equal(button.props['aria-expanded'], !initial)
        assert.equal(panel.style.display === 'none', Boolean(initial))
        assert.equal(Object.keys(useShellStore().expandedNavKeys).filter((key) => Boolean(before[key]) !== Boolean(useShellStore().expandedNavKeys[key])).length, 1)
        ;(button.props.onClick as () => void)()
        await nextTick()
        assert.equal(button.props['aria-expanded'], initial)
      }
      assert.equal(navigations, 0, 'disclosures do not navigate or close the mobile drawer')
      assert.equal(router.currentRoute.value.path, '/fba-inventory')
      collapsed.value = true
      await nextTick()
      const groupButton = all(root).find((el) => el.tag === 'button' && el.props.title === t('nav.group.operations'))!
      ;(groupButton.props.onClick as () => void)()
      await nextTick()
      assert.equal(groupButton.props['aria-expanded'], false)
      await router.push('/sales')
      await nextTick()
      assert.equal(groupButton.props['aria-expanded'], true)
      assert.equal(useShellStore().navGroupKey, 'nav.group.operations')
      assert.equal(useShellStore().expandedNavKeys['nav.salesGroup'], true)
      const salesSubButton = all(root).find((el) => el.tag === 'button' && el.props.title === t('nav.salesGroup'))!
      ;(salesSubButton.props.onClick as () => void)()
      ;(groupButton.props.onClick as () => void)()
      await nextTick()
      assert.equal(groupButton.props['aria-expanded'], false)
      assert.equal(salesSubButton.props['aria-expanded'], false)
      const orderTimeTarget = router.resolve({ name: 'sales-order-time' })
      assert.equal(orderTimeTarget.name, 'sales-order-time')
      assert.equal(orderTimeTarget.href, '/sales-order-time')
      await router.push(orderTimeTarget)
      await nextTick()
      assert.equal(useShellStore().navGroupKey, 'nav.group.operations')
      assert.equal(useShellStore().expandedNavKeys['nav.group.operations'], true)
      assert.equal(useShellStore().expandedNavKeys['nav.salesGroup'], true)
      assert.equal(groupButton.props['aria-expanded'], true)
      assert.equal(salesSubButton.props['aria-expanded'], true)
      await router.push('/overview-anomalies')
      await nextTick()
      assert.equal(useShellStore().navGroupKey, 'nav.group.operations')
      await router.push('/mcp-credentials')
      await nextTick()
      assert.equal(useShellStore().expandedNavKeys['nav.group.settings'], true)
      assert.equal(useShellStore().expandedNavKeys['nav.group.mcpServices'], true)
    } finally {
      app.unmount()
    }
  })
})

describe('NavRail desktop bar: grouped flyout', () => {
  it('renders one icon + label button per group, each controlling a closed flyout that holds the whole group', async () => {
    const html = await render(NavRail, { collapsed: false, variant: 'bar' }, '/fba-inventory')
    const buttons = html.match(/<button\b[^>]*class="nbar__group[^"]*"[^>]*>/g) ?? []
    assert.equal(buttons.length, NAVIGATION.length)
    for (const group of NAVIGATION) {
      const button = buttons.find((tag) => tag.includes(`title="${escapeHtml(t(group.labelKey))}"`))!
      assert.ok(button, group.labelKey)
      assert.ok(button.includes('aria-expanded="false"'), 'closed until opened')
      assert.equal(button.includes('nbar__group--active'), group.labelKey === 'nav.group.operations', 'only the route group is marked')
      const id = /aria-controls="([^"]+)"/.exec(button)![1]!
      const panel = (html.match(/<div\b[^>]*>/g) ?? []).find((tag) => tag.includes(`id="${id}"`))!
      assert.ok(panel && panel.includes('nbar__flyout') && panel.includes('display:none'), group.labelKey)
    }
    const inventory = html.indexOf(`aria-label="${escapeHtml(t('nav.group.inventory'))}"`)
    assert.ok(inventory > html.indexOf('href="/sales"') && html.indexOf('href="/fba-inventory"') > inventory, 'nested sections stay inside their group flyout')
  })

  it('opens on click, closes on a second click, follows hover until a click pins it, and the pointer leaving closes an unpinned one', async (context) => {
    context.mock.method(useOperationsProjects(), 'ensureLoaded', async () => {})
    interface Node { tag: string; props: Record<string, unknown>; style: { display: string }; children: Node[]; parent: Node | null }
    const node = (tag: string): Node => ({ tag, props: {}, style: { display: '' }, children: [], parent: null })
    const host = createRenderer<Node, Node>({
      createElement: node, createText: () => node('#text'), createComment: () => node('#comment'),
      insertStaticContent: () => [node('#static'), node('#static')],
      setText: () => {}, setElementText: () => {}, setScopeId: () => {},
      patchProp: (el, key, _previous, value) => { el.props[key] = value },
      parentNode: (el) => el.parent,
      nextSibling: (el) => el.parent?.children[el.parent.children.indexOf(el) + 1] ?? null,
      insert: (el, parent, anchor) => {
        el.parent = parent
        const at = anchor ? parent.children.indexOf(anchor) : -1
        if (at >= 0) parent.children.splice(at, 0, el)
        else parent.children.push(el)
      },
      remove: (el) => {
        if (el.parent) el.parent.children.splice(el.parent.children.indexOf(el), 1)
        el.parent = null
      },
    })
    const all = (el: Node): Node[] => [el, ...el.children.flatMap(all)]
    const root = node('root')
    const router = createRouter({ history: createMemoryHistory(), routes: testRoutes() })
    await router.push('/sales')
    // The outside-click listener is the only DOM access of the bar variant.
    ;(globalThis as unknown as { document: unknown }).document = { addEventListener() {}, removeEventListener() {} }
    const app = host.createApp({ render: () => h(NavRail, { collapsed: false, variant: 'bar' }) })
    app.use(router).use(pinia)
    app.mount(root)
    try {
      const buttons = all(root).filter((el) => el.tag === 'button' && String(el.props.class).includes('nbar__group'))
      assert.equal(buttons.length, NAVIGATION.length)
      const [overview, operations] = buttons as [Node, Node]
      const nav = all(root).find((el) => el.tag === 'nav')!
      const fire = async (el: Node, name: string): Promise<void> => { (el.props[name] as () => void)(); await nextTick() }
      const shown = (button: Node): boolean => all(root).find((el) => el.props.id === button.props['aria-controls'])!.style.display !== 'none'
      const expanded = (button: Node): boolean => button.props['aria-expanded'] === true
      await fire(overview, 'onClick')
      assert.ok(expanded(overview) && shown(overview))
      await fire(overview, 'onClick')
      assert.ok(!expanded(overview) && !shown(overview))
      await fire(operations, 'onMouseenter')
      assert.ok(expanded(operations) && shown(operations), 'hover opens')
      await fire(nav, 'onMouseleave')
      assert.ok(!expanded(operations) && !shown(operations), 'leaving closes an unpinned flyout')
      await fire(operations, 'onClick')
      await fire(nav, 'onMouseleave')
      assert.ok(expanded(operations), 'a clicked flyout stays pinned while the pointer is away')
      await fire(overview, 'onMouseenter')
      assert.ok(expanded(operations) && !expanded(overview), 'hover never steals a pinned flyout')
      assert.equal(router.currentRoute.value.path, '/sales', 'opening and closing flyouts never navigates')
    } finally {
      app.unmount()
      delete (globalThis as unknown as { document?: unknown }).document
    }
  })
})

describe('visited page tabs (presentation state only)', () => {
  const tab = (key: string, to = `/${key}`) => ({ key, to, labelKey: 'nav.sales' as const, detail: null })

  it('keeps one tab per key, refreshes its path, caps the list at the newest tabs and closes by key', () => {
    const store = usePageTabsStore()
    store.visit(tab('sales'))
    store.visit(tab('sales', '/sales?view=x'))
    assert.deepEqual(store.tabs.map((entry) => [entry.key, entry.to]), [['sales', '/sales?view=x']])
    for (let at = 0; at < MAX_PAGE_TABS + 2; at++) store.visit(tab(`page-${at}`))
    assert.equal(store.tabs.length, MAX_PAGE_TABS)
    assert.equal(store.tabs.at(-1)?.key, `page-${MAX_PAGE_TABS + 1}`, 'the newest tab is never the one dropped')
    store.close(`page-${MAX_PAGE_TABS + 1}`)
    assert.ok(!store.tabs.some((entry) => entry.key === `page-${MAX_PAGE_TABS + 1}`))
  })

  it('marks the current route as the single active tab, links every tab to its original route and offers close once there are several', async () => {
    const only = await render(PageTabs, {}, '/sales')
    assert.equal(count(only, /class="pt__tab\b/g), 1)
    assert.equal(count(only, /class="pt__close"/g), 0, 'the last tab cannot be closed')
    usePageTabsStore().visit(tab('overview'))
    const html = await render(PageTabs, {}, '/sales')
    assert.equal(count(html, /aria-current="page"/g), 1)
    assert.ok(anchors(html, '/sales')[0]!.includes('aria-current="page"'))
    assert.equal(anchors(html, '/overview').length, 1)
    assert.equal(count(html, /class="pt__close"/g), 2)
    assert.ok(html.includes(escapeHtml(t('shell.closeTab', { name: t('nav.sales') }))))
  })

  it('gives a detail route its own tab with the id, and never records the not-found page', async () => {
    const detail = await render(PageTabs, {}, '/advertising/campaigns/SYN-M/SYN-C')
    assert.ok(detail.includes(`${escapeHtml(t('detail.title'))} · SYN-C`))
    assert.equal(anchors(detail, '/advertising/campaigns/SYN-M/SYN-C').length, 1)
    setActivePinia((pinia = createPinia()))
    const missing = await render(PageTabs, {}, '/no-such-page')
    assert.equal(count(missing, /class="pt__tab\b/g), 0)
  })
})

describe('PageFrame regions (SSR)', () => {
  it('keeps every public slot and the additive ERP workspace regions in document order', async () => {
    const slot = (name: string) => () => h('i', { 'data-slot': name })
    const Host = defineComponent({
      render: () =>
        h(PageFrame, { title: 'SYN 标题', subtitle: 'SYN 副标题' }, {
          leading: slot('leading'),
          context: slot('context'),
          tabs: slot('tabs'),
          actions: slot('actions'),
          query: slot('query'),
          scope: slot('scope'),
          notices: slot('notices'),
          summary: slot('summary'),
          trend: slot('trend'),
          master: slot('master'), default: slot('default'), aside: slot('aside'), footer: slot('footer'),
        }),
    })
    const html = await render(Host, {}, '/sales')
    const order = ['leading', 'context', 'tabs', 'actions', 'query', 'scope', 'notices', 'master', 'summary', 'trend', 'default', 'aside', 'footer'].map((name) => html.indexOf(`data-slot="${name}"`))
    assert.ok(order.every((at) => at >= 0), 'every slot rendered')
    assert.deepEqual([...order].sort((a, b) => a - b), order, 'slot order')
    for (const region of ['frame__mast', 'frame__tabs', 'frame__query', 'frame__scope', 'frame__notices', 'frame__workspace', 'frame__canvas', 'frame__master', 'frame__aside', 'frame__footer', 'frame__body']) {
      assert.ok(html.includes(region), region)
    }
    assert.match(html, /<h1 class="frame__title"[^>]*>SYN 标题<\/h1>/)
  })
})

describe('layout contracts (raw source text)', () => {
  const sources = import.meta.glob(
    [
      '../src/views/operations/top100/Top100Panel.vue',
      '../src/views/advertising/ads.css',
      '../src/views/mcp/McpBrowserView.vue',
      '../src/views/overview/overview.css',
      '../src/views/operations/competitorMonitoring/CompetitorMonitoringPanel.vue',
      '../src/components/layout/PageFrame.vue',
      '../src/views/overview/OverviewView.vue',
      '../src/components/shell/AppShell.vue',
      '../src/components/shell/TopBar.vue',
      '../src/views/sales/sales.css',
      '../src/views/operations/operations.css',
      '../src/styles/*.css',
    ],
    { query: '?raw', import: 'default', eager: true },
  ) as Record<string, string>
  const src = (suffix: string): string => {
    const hit = Object.entries(sources).find(([path]) => path.endsWith(suffix))
    assert.ok(hit, suffix)
    return hit[1]
  }

  it('contains native table accessibility helpers inside their scroll regions', () => {
    // Bounded two-axis scroll box now (was overflow-x only): the rows scroll inside it so the sticky header group stays visible.
    assert.match(src('operations.css'), /\.od-table-wrap\s*\{[^}]*position:\s*relative;[^}]*overflow:\s*auto;[^}]*max-height:\s*var\(--yfn-table-max-h\);/)
    assert.match(src('sales.css'), /\.sl-scroll\s*\{[^}]*position:\s*relative;[^}]*overflow:\s*auto;/)
    assert.match(src('ads.css'), /\.ads-scroll\s*\{[^}]*position:\s*relative;[^}]*overflow:\s*auto;/)
  })

  // Superseded: the in-page OvJumpNav strip teleported into the topbar belonged to the old single-scroll overview. The overview
  // is now a workspace page (period / legacy desks) whose one switch lives in the PageFrame #tabs slot; the topbar keeps its
  // single page-tools target and the overview no longer teleports a second copy of any navigation into it.
  it('keeps one overview workspace switch in the PageFrame tabs slot, not duplicated into the topbar', () => {
    const overview = src('OverviewView.vue')
    assert.doesNotMatch(overview, /<OvJumpNav\b|<Teleport\b/)
    assert.equal(count(overview, /class="ov-desk-switch"/g), 1)
    const tabs = overview.slice(overview.indexOf('<template #tabs>'), overview.indexOf('</template>', overview.indexOf('<template #tabs>')))
    assert.match(tabs, /<div class="ov-desk-switch" role="group" :aria-label="t\('overview\.ws\.workspaces'\)">/)
    assert.match(tabs, /<button v-for="entry in desks" :key="entry\.value" type="button" :data-workspace="entry\.value" :aria-controls="entry\.controls"\s+:aria-pressed="desk === entry\.value" @click="select\(entry\.value\)">/)
    assert.equal(count(src('TopBar.vue'), /id="topbar-page-tools"/g), 1, 'the topbar keeps exactly one page-tools target')
  })

  it('keeps bounded available-width analysis splits and compact ERP product rows', () => {
    const top100 = src('Top100Panel.vue')
    assert.match(top100, /t100p__toolbar/)
    // Current toolbar grammar: scope group left, one actions group (buttons + the native date field) pushed right and wrapping.
    assert.match(top100, /<div class="t100p__actions">[\s\S]*?<label class="t100p__date">\s*<span>\{\{ t\('ops\.t100\.filter\.date'\) \}\}<\/span>\s*<input type="date" :value="selectedDate" :max="businessDate \?\? undefined" @change="changeDate" \/>\s*<\/label>\s*<\/div>/)
    assert.match(top100, /\.t100p__toolbar\s*\{[^}]*flex-wrap: wrap;[^}]*justify-content: space-between;/)
    assert.match(top100, /\.t100p__actions\s*\{\s*margin-left: auto;\s*\}/)
    assert.match(top100, /\.t100p__date input\s*\{\s*min-width: 0;\s*max-width: 100%;/)
    assert.doesNotMatch(top100, /<T100SnapshotList|t100p__side/)
    assert.match(top100, /flex-wrap: wrap/)
    const ads = src('ads.css')
    assert.match(ads, /@container ads-sheet \(min-width: 960px\)[\s\S]*minmax\(600px, 1fr\) minmax\(340px, 400px\)/)
    const mcp = src('McpBrowserView.vue')
    // Current MCP browser: one column by default, a fixed 264px catalog beside a shrinkable detail column from 1024px.
    assert.match(mcp, /\.browser\s*\{\s*display: grid;\s*grid-template-columns: minmax\(0, 1fr\);/)
    assert.match(mcp, /@media \(min-width: 1024px\)\s*\{\s*\.browser\s*\{\s*grid-template-columns: 264px minmax\(0, 1fr\);/)
    const frame = src('PageFrame.vue')
    assert.match(frame, /@media \(min-width: 1280px\)/)
    assert.match(frame, /\.frame--analysis \.frame__canvas--summary[^}]*minmax\(0, 1fr\) 300px/)
    const competitor = src('CompetitorMonitoringPanel.vue')
    assert.match(competitor, /\.cp-card \{[^}]*grid-template-columns: 48px minmax\(0, 1fr\)/)
    assert.match(competitor, /@media \(max-width: 639px\) \{ \.cp-card \{ grid-template-columns: minmax\(0, 1fr\); \} \}/)
    assert.doesNotMatch(competitor, /@container cp-grid/)
  })

  it('sets no size container on PageFrame (non-teleported dialogs live inside the canvas)', () => {
    const frame = src('PageFrame.vue')
    const style = frame.slice(frame.indexOf('<style'))
    assert.ok(!/container(-type)?\s*:/.test(style))
  })

  it('replaces the dock + section panel with ONE compact rail and keeps the mobile drawer', () => {
    const shell = src('AppShell.vue')
    assert.ok(!/import\s+ModuleDock|<ModuleDock\b/.test(shell), 'the legacy dock is not used by the shell')
    assert.ok(!/yfn-dock-w|yfn-section-w|v-show/.test(shell), 'no second column and no hidden panel')
    assert.equal(count(shell, /<NavRail\b/g), 2, 'desktop rail + mobile drawer tree')
    assert.match(shell, /<NavRail v-if="!isMobile"[^>]*:collapsed="collapsed"/)
    assert.match(shell, /<el-drawer[\s\S]*<NavRail :collapsed="false"/)
    assert.match(shell, /grid-template-columns:\s*var\(--yfn-rail-w\) minmax\(0, 1fr\)/)
    assert.match(shell, /\.shell--collapsed\s*\{\s*grid-template-columns:\s*var\(--yfn-rail-w-collapsed\) minmax\(0, 1fr\)/)
    assert.match(shell, /\.shell--mobile\s*\{\s*grid-template-columns:\s*minmax\(0, 1fr\)/)
    assert.match(shell, /<TopBar[\s\S]*@toggle="onToggle"/)
    const tokens = src('tokens.css')
    const px = (name: string): number => Number(new RegExp(`${name}:\\s*(\\d+)px`).exec(tokens)?.[1])
    // Dim Slate redesign (carbon-C): 58px icon + 2-character label dock with grouped flyout, compacting to 46px icon-only.
    assert.equal(px('--yfn-rail-w'), 58, '58px icon + 2-character label dock')
    assert.equal(px('--yfn-rail-w-collapsed'), 46, 'compact icon-only dock')
    assert.ok(px('--yfn-rail-w-collapsed') < px('--yfn-rail-w'), 'collapsing trims the dock to icon-only')
  })

  // The only allowed table-element selector is the zero-specificity native table font rule that erp-presentation.test.ts
  // requires (it keeps every el-* table out); any other bare table/thead/tbody/tr/th/td selector still fails.
  it('uses no @layer and no bare table element selectors in the global stylesheets (except the zero-specificity native font rule)', () => {
    const nativeFont = 'table:where(:not([class^="el-"]):not([class*=" el-"]))'
    let nativeFontRules = 0
    for (const [path, css] of Object.entries(sources).filter(([path]) => path.includes('/styles/'))) {
      assert.ok(!css.includes('@layer'), `${path}: @layer`)
      const selectors = css.replace(/\/\*[\s\S]*?\*\//g, '').match(/[^{}]+(?=\{)/g) ?? []
      for (const selector of selectors) {
        for (const part of selector.split(',')) {
          if (part.trim() === nativeFont) { nativeFontRules++; continue }
          assert.ok(!/^\s*(table|thead|tbody|tfoot|tr|th|td)\b/.test(part), `${path}: bare table selector "${part.trim()}"`)
        }
      }
    }
    assert.equal(nativeFontRules, 1, 'exactly one zero-specificity native table font rule')
    assert.match(src('base.css'), /table:where\(:not\(\[class\^="el-"\]\):not\(\[class\*=" el-"\]\)\)\s*\{\s*font-family:\s*var\(--yfn-font-table\);\s*\}/)
  })
})

describe('theme resolver and TopBar theme switch', () => {
  it('defaults to light, follows system media query in system mode, and lets persisted values win', () => {
    assert.equal(parseThemeMode(null), 'light')
    assert.equal(parseThemeMode(undefined), 'light')
    assert.equal(parseThemeMode('unknown'), 'light')
    assert.equal(resolveTheme(null, true), 'light', 'default is light even when OS prefers dark')
    assert.equal(resolveTheme(null, false), 'light')
    assert.equal(resolveTheme('system', false), 'light', 'system follows light media query')
    assert.equal(resolveTheme('system', true), 'dark', 'system follows dark media query')
    assert.equal(resolveTheme('dark', false), 'dark', 'persisted dark wins over light media query')
    assert.equal(resolveTheme('light', true), 'light', 'persisted light wins over dark media query')
  })

  it('renders the accessible 3-state theme segmented switch in TopBar and updates reactive state', async () => {
    setThemeMode('light')
    const html = await render(TopBar, TOPBAR_PROPS, '/overview')
    assert.match(html, /class="topbar__theme"[^>]*role="group"/)
    assert.match(html, /data-theme-mode="light"[^>]*aria-pressed="true"|<button[^>]*aria-pressed="true"[^>]*data-theme-mode="light"/)
    assert.match(html, /data-theme-mode="dark"/)
    assert.match(html, /data-theme-mode="system"/)
    assert.equal(count(html, /aria-current="page"/g), 1)

    const theme = useTheme()
    theme.setMode('dark')
    assert.equal(theme.mode.value, 'dark')
    assert.equal(theme.resolved.value, 'dark')
    theme.setMode('light')
    assert.equal(theme.mode.value, 'light')
    assert.equal(theme.resolved.value, 'light')
  })
})
