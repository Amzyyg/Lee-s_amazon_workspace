// ERP routes: URLs and defaults stay stable; section metadata follows the business-domain sidebar.
import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router'
import { defineComponent, h, type Component } from 'vue'
import { installAuthGuard, routeComponent, setRoutePrefetcher } from '../auth/guard'
import { isAuthenticated } from '../auth/session'
import { t, type MessageFamily, type MessageKey } from '../i18n'
import { installPostAuthGuard } from '../plugins/workbench'
import { ASIN_TAB_QUERY, legacyAsinRedirect } from '../views/diagnostics/asinRoute'

declare module 'vue-router' {
  interface RouteMeta {
    titleKey?: MessageKey
    sectionKey?: MessageKey
    /** Nav item highlighted for this route (when the route itself is not a nav item). */
    navRoute?: string
    /** Rendered full-screen without the ERP shell (App.vue bypasses AppShell). Used by the Agent workspace only. */
    standalone?: boolean
    /** The only route reachable without a login (the admin login page). Rendered full-screen, before AppShell and Agent. */
    public?: boolean
    /** Query names that join the path params in the shell tab identity of a detail route (e.g. the exact shop of an ASIN page). */
    tabQuery?: readonly string[]
  }
}

/**
 * The research workspace reads `entry` only at setup, so each entry gets its own lazy wrapper component instance:
 * navigating between the two research routes remounts the page instead of reusing it with the old entry.
 */
function researchEntryComponent(entry: 'category' | 'product'): () => Promise<Component> {
  return () =>
    import('../views/agent/research/ResearchWorkspace.vue').then(({ default: ResearchWorkspace }) =>
      defineComponent({
        name: entry === 'category' ? 'CategoryResearchWorkspace' : 'ProductResearchWorkspace',
        setup() {
          return () => h(ResearchWorkspace, { entry })
        },
      }),
    )
}

const routes: RouteRecordRaw[] = [
  { path: '/', redirect: { name: 'overview' } },
  {
    path: '/overview',
    name: 'overview',
    component: () => import('../views/overview/OverviewView.vue'),
    meta: { titleKey: 'overview.title', sectionKey: 'nav.group.overview' },
  },
  {
    // Products overview & product management: own read-only GET /api/products/*; /listings remains unchanged under basic data.
    path: '/overview/products/:tab?',
    name: 'products',
    component: () => import('../views/products/ProductsView.vue'),
    beforeEnter: (to) => {
      const tab = to.params.tab
      if (tab === undefined || tab === '' || tab === 'overview' || tab === 'listings') return true
      return { name: 'products', query: to.query, replace: true }
    },
    meta: { titleKey: 'products.title', sectionKey: 'nav.group.overview' },
  },
  {
    // Overview anomalies: an independent page (own GET /api/overview/anomalies); /overview and its query are unchanged.
    path: '/overview/anomalies',
    name: 'overview-anomalies',
    component: () => import('../views/anomalies/AnomaliesView.vue'),
    meta: { titleKey: 'anomalies.title', sectionKey: 'nav.group.overview' },
  },
  {
    // Business diagnostics cockpit: own read-only GET /api/business-diagnostics/*; /overview and anomalies are unchanged.
    path: '/overview/diagnostics',
    name: 'business-diagnostics',
    component: () => import('../views/diagnostics/DiagnosticsView.vue'),
    meta: { titleKey: 'bd.title', sectionKey: 'nav.group.overview' },
  },
  {
    // Independent full ASIN diagnostics page with its own shell tab (account + market + ASIN). It replaces the old right-hand
    // drawer; old ?asin= deep links of the cockpit are redirected here before the cockpit mounts (guard below).
    path: '/overview/diagnostics/asin/:asin',
    name: 'business-diagnostics-asin',
    component: () => import('../views/diagnostics/AsinDiagnosticsView.vue'),
    meta: { titleKey: 'bd.asin.tabTitle', sectionKey: 'nav.group.overview', navRoute: 'business-diagnostics', tabQuery: ASIN_TAB_QUERY },
  },
  {
    path: '/overview/business-analysis',
    name: 'business-analysis',
    component: () => import('../views/business-analysis/BusinessAnalysisView.vue'),
    meta: { titleKey: 'businessAnalysis.title', sectionKey: 'nav.group.operations' },
  },
  {
    // Daily Operating Review: own read-only GET /api/daily-review/*; must precede the generic /operations/:projectId route.
    path: '/operations/daily-review',
    name: 'daily-review',
    component: () => import('../views/dailyReview/DailyReviewView.vue'),
    meta: { titleKey: 'dr.title', sectionKey: 'nav.group.operations' },
  },
  {
    path: '/operations/promotion-calendar',
    name: 'promotion-calendar',
    component: () => import('../views/operations/promotionCalendar/PromotionCalendarView.vue'),
    meta: { titleKey: 'promo.title', sectionKey: 'nav.group.operations' },
  },
  {
    // Amazon browser competitor monitor: own read-only GET /api/amazon-monitor/*; independent of the existing competitor
    // module; must precede the generic /operations/:projectId route.
    path: '/operations/amazon-monitor',
    name: 'amazon-monitor',
    component: () => import('../views/operations/amazonMonitor/AmazonMonitorView.vue'),
    meta: { titleKey: 'amz.nav', sectionKey: 'nav.group.operations' },
  },
  {
    // Operations Dashboard (docs/frontend-design/operations-dashboard/DESIGN.md 4): selection lives in the path.
    path: '/operations/:projectId?/:siteCode?/:moduleKey?',
    name: 'operations',
    component: () => import('../views/operations/OperationsView.vue'),
    meta: { titleKey: 'ops.title', sectionKey: 'nav.group.operations' },
  },
  {
    path: '/settings/api-keys',
    name: 'model-settings',
    component: () => import('../views/modelSettings/ModelSettingsView.vue'),
    meta: { titleKey: 'models.title', sectionKey: 'nav.group.platform' },
  },
  {
    // Shared MCP services (docs/frontend-design/operations-dashboard/SHARED_SERVICES_DESIGN.md 2): global keys.
    path: '/mcp-services/credentials',
    name: 'mcp-credentials',
    component: () => import('../views/mcpServices/McpCredentialsView.vue'),
    meta: { titleKey: 'mcpsvc.credentials.title', sectionKey: 'nav.group.platform' },
  },
  {
    // Central runs and usage of every implemented MCP consumer; tab in the path, filters in the query.
    path: '/mcp-services/activity/:tab?',
    name: 'mcp-activity',
    component: () => import('../views/mcpServices/McpActivityView.vue'),
    meta: { titleKey: 'mcpsvc.activity.title', sectionKey: 'nav.group.platform' },
  },
  {
    path: '/advertising/campaigns',
    name: 'adv-campaigns',
    component: () => import('../views/advertising/CampaignsView.vue'),
    meta: { titleKey: 'nav.campaigns', sectionKey: 'nav.group.advertising' },
  },
  {
    path: '/advertising/campaigns/:marketId/:campaignId',
    name: 'adv-campaign-detail',
    component: () => import('../views/advertising/CampaignDetailView.vue'),
    meta: { titleKey: 'detail.title', sectionKey: 'nav.group.advertising', navRoute: 'adv-campaigns' },
  },
  // The legacy app has no standalone term page: keyword-global and search-term-global are tabs of the campaign detail.
  { path: '/advertising/terms', name: 'adv-terms', redirect: { name: 'adv-campaigns' } },
  {
    path: '/sales',
    name: 'sales',
    component: () => import('../views/sales/SalesView.vue'),
    meta: { titleKey: 'nav.sales', sectionKey: 'nav.group.performance' },
  },
  {
    path: '/sales/order-time',
    name: 'sales-order-time',
    component: () => import('../views/sales/orderTime/OrderTimeView.vue'),
    meta: { titleKey: 'nav.orderTime', sectionKey: 'nav.salesGroup' },
  },
  {
    // Goal Management > Performance Goals: own /api/performance-goals/* (docs/performance-goals.md); no other route changes.
    path: '/goals/performance',
    name: 'performance-goals',
    component: () => import('../views/goals/PerformanceGoalsView.vue'),
    meta: { titleKey: 'pg.title', sectionKey: 'nav.group.performance' },
  },
  {
    // FBA inventory aging: own read-only GET /api/inventory/aging; the FBA inventory routes below are unchanged.
    path: '/inventory/aging',
    name: 'inventory-aging',
    component: () => import('../views/inventoryAging/InventoryAgingView.vue'),
    meta: { titleKey: 'nav.inventoryAging', sectionKey: 'nav.group.inventory' },
  },
  // Domestic stock used to be an FBA tab. An existing bookmark opens the warehouse view of its own page: that
  // is the table the old link showed, and its `t.*` filter keys carry over unchanged.
  {
    path: '/inventory/fba/domestic',
    redirect: (to) => ({ name: 'domestic-inventory', params: { view: 'warehouse' }, query: to.query }),
  },
  {
    path: '/inventory/fba/:mode?',
    name: 'fba-inventory',
    component: () => import('../views/inventory/FbaInventoryView.vue'),
    meta: { titleKey: 'nav.fbaInventory', sectionKey: 'nav.group.inventory' },
  },
  {
    path: '/fba-transit',
    name: 'fba-transit',
    component: () => import('../views/fbaTransit/FbaTransitView.vue'),
    meta: { titleKey: 'nav.fbaTransit', sectionKey: 'nav.group.inventory' },
  },
  {
    path: '/inventory/domestic/:view?',
    name: 'domestic-inventory',
    component: () => import('../views/inventory/DomesticInventoryView.vue'),
    meta: { titleKey: 'nav.domesticInventory', sectionKey: 'nav.group.inventory' },
  },

  {
    path: '/product-reviews/:source?',
    name: 'product-reviews',
    component: () => import('../views/reviews/ProductReviewsView.vue'),
    meta: { titleKey: 'nav.productReviews', sectionKey: 'nav.group.catalog' },
  },
  {
    path: '/listings',
    name: 'listings',
    component: () => import('../views/listings/ListingsView.vue'),
    meta: { titleKey: 'nav.listings', sectionKey: 'nav.group.catalog' },
  },
  {
    path: '/shops',
    name: 'shops',
    component: () => import('../views/shops/ShopsView.vue'),
    meta: { titleKey: 'nav.shops', sectionKey: 'nav.group.catalog' },
  },
  {
    // Sales personnel allocation: own /api/sales-personnel/*; an independent route under the basic-data group.
    path: '/sales-personnel',
    name: 'sales-personnel',
    component: () => import('../views/salesPersonnel/SalesPersonnelView.vue'),
    meta: { titleKey: 'sp.title', sectionKey: 'nav.group.performance' },
  },
  {
    // One route for catalog and dataset so the view instance and its URL state stay consistent.
    path: '/data/:datasetId?',
    name: 'data',
    component: () => import('../views/data/DataExplorerView.vue'),
    meta: { titleKey: 'nav.data', sectionKey: 'nav.group.platform' },
  },
  {
    path: '/mcp',
    name: 'mcp',
    component: () => import('../views/mcp/McpBrowserView.vue'),
    meta: { titleKey: 'nav.mcp', sectionKey: 'nav.group.platform' },
  },
  {
    path: '/collection',
    name: 'collection',
    component: () => import('../views/collection/CollectionView.vue'),
    meta: { titleKey: 'nav.collection', sectionKey: 'nav.group.platform' },
  },
  {
    // Tools > Word Repeater: a purely local page (no backend, no API, no storage) inside the authenticated ERP shell.
    path: '/tools/word-repeater',
    name: 'tools-word-repeater',
    component: () => import('../views/tools/WordRepeaterView.vue'),
    meta: { titleKey: 'tools.wordRepeater.title', sectionKey: 'nav.group.tools' },
  },
  // The Tools group has a single page, so its bare path opens it.
  { path: '/tools', redirect: { name: 'tools-word-repeater' } },
  {
    // Business Agent standalone workspace (/api/agent/v2/*): signed-in standalone view.
    path: '/agent/business',
    name: 'business-agent',
    component: () => import('../views/agent/BusinessAgentView.vue'),
    meta: { titleKey: 'agent.chat.title', sectionKey: 'nav.group.operations', standalone: true },
  },
  {
    // Category market research standalone workspace (/api/agent/v2/research/*): own wrapper so switching from product research remounts it.
    path: '/agent/category-research',
    name: 'category-research',
    component: researchEntryComponent('category'),
    meta: { titleKey: 'agent.categoryResearch.title', sectionKey: 'nav.group.operations', standalone: true },
  },
  {
    // Product research standalone workspace (/api/agent/v2/research/*): own wrapper so switching from category research remounts it.
    path: '/agent/product-research',
    name: 'product-research',
    component: researchEntryComponent('product'),
    meta: { titleKey: 'agent.productResearch.title', sectionKey: 'nav.group.operations', standalone: true },
  },
  {
    // Operations VOC analysis standalone workspace (/api/agent/v2/voc/*).
    path: '/agent/voc-analysis',
    name: 'voc-analysis',
    component: () => import('../views/agent/voc/VocWorkspace.vue'),
    meta: { titleKey: 'agent.vocAnalysis.title', sectionKey: 'nav.group.operations', standalone: true },
  },
  {
    // Single-admin login (docs/admin-login.md). Every other route is behind the auth gate (src/auth/guard.ts).
    path: '/login',
    name: 'login',
    component: () => import('../views/auth/LoginView.vue'),
    meta: { titleKey: 'auth.login.title', public: true },
  },
  {
    path: '/:pathMatch(.*)*',
    name: 'not-found',
    component: () => import('../views/NotFoundView.vue'),
    meta: { titleKey: 'notFound.title' },
  },
]

// Every lazy page goes through the shared, deduplicated component loader: the auth gate starts the target's chunk while it
// checks the session, and the router reuses that same promise here instead of starting a second request.
for (const record of routes) {
  if (typeof record.component === 'function') record.component = routeComponent(record.component as () => Promise<Component>)
}

export const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes,
  scrollBehavior: () => ({ top: 0 }),
})

// Old cockpit deep links naming one ASIN (?acct&mkt&asin) open the full ASIN page; registered before the auth guard so a
// login redirect keeps the final target. The cockpit (and its dashboard request) never mounts for such a link.
router.beforeEach((to) => (to.name === 'business-diagnostics' ? (legacyAsinRedirect(to.query) ?? true) : true))

installAuthGuard(router)

/**
 * Page-family dictionaries (base/parity slices and non-Agent feature tables) are loaded on demand. Shell, nav, route
 * titles, shared parity, auth and Agent text stay eager, so this runs after the auth gate and before `beforeEnter`,
 * component resolution, the title update and rendering; the loader caches every slice, so a second visit is free.
 */
const ROUTE_FAMILIES: Record<string, readonly MessageFamily[]> = {
  'adv-campaigns': ['advertising', 'parityAdvertising'],
  'adv-campaign-detail': ['advertising', 'parityAdvertising', 'jev', 'models'],
  sales: ['sales', 'paritySales', 'anomalies'],
  'sales-order-time': ['sales'],
  'performance-goals': ['sales', 'diagnostics', 'goals'],
  'sales-personnel': ['sales', 'salesPersonnel'],
  'fba-inventory': ['inventory', 'parityInventory', 'aging', 'fbaDistribution', 'fbaWorkspace'],
  'fba-transit': ['inventory', 'parityInventory'],
  'domestic-inventory': ['inventory', 'parityInventory', 'aging', 'domesticWorkspace'],
  'inventory-aging': ['inventory', 'aging'],
  'product-reviews': ['catalog'],
  listings: ['catalog'],
  shops: ['catalog'],
  products: ['catalog', 'products'],
  collection: ['collection', 'parityCollection'],
  overview: ['platform', 'parityOverview', 'overviewWorkspace'],
  'overview-anomalies': ['platform', 'anomalies'],
  'business-diagnostics': ['platform', 'diagnostics'],
  'business-diagnostics-asin': ['platform', 'diagnostics'],
  'business-analysis': ['platform'],
  'daily-review': ['platform', 'diagnostics', 'dailyReview', 'jev'],
  'promotion-calendar': ['platform', 'promotions'],
  'amazon-monitor': ['platform', 'amazonMonitor'],
  operations: ['platform', 'operations', 'competitor'],
  'model-settings': ['platform', 'models'],
  'mcp-credentials': ['platform', 'operations', 'sharedServices'],
  'mcp-activity': ['platform', 'operations', 'sharedServices'],
  data: ['platform'],
  mcp: ['platform'],
  'tools-word-repeater': ['platform', 'tools'],
  'not-found': ['platform'],
}

/** Pages that send no business read of their own: the first-page gate must not wait there, so the poll starts at once. */
const REQUEST_FREE_ROUTES = new Set(['tools-word-repeater', 'not-found'])

installPostAuthGuard(router, ROUTE_FAMILIES, REQUEST_FREE_ROUTES)

/**
 * Warms a route's page chunk through the same deduplicated loader the gate and the router use. It runs no navigation, no
 * guard and no API request: only that page's own import. The nav rail calls it on hover/focus, which is immediate and
 * therefore ahead of the idle queue below.
 */
export function warmRouteCode(name: string): void {
  if (!router.hasRoute(name)) return
  const component = router.resolve({ name }).matched.at(-1)?.components?.default as unknown
  if (typeof component !== 'function') return
  ;(component as () => Promise<Component>)().catch(() => {})
}

// The rail warms the same chunks on hover/focus through src/auth/guard.ts, which imports no router history.
setRoutePrefetcher(warmRouteCode)

/** Routes warmed one at a time once the first signed-in page has painted; the route already shown is skipped. */
const IDLE_PREFETCH = ['overview', 'adv-campaigns', 'sales'] as const
let warmedOnce = false

function whenIdle(run: () => void): void {
  const idle = (globalThis as { requestIdleCallback?: (callback: () => void) => number }).requestIdleCallback
  if (idle === undefined) globalThis.setTimeout(run, 200)
  else idle(() => run())
}

function warmNext(name: string | null): void {
  const queue: string[] = IDLE_PREFETCH.filter((route) => route !== name)
  const step = (): void => {
    const next = queue.shift()
    if (next === undefined) return
    warmRouteCode(next)
    whenIdle(step)
  }
  whenIdle(step)
}

router.afterEach((to) => {
  if (!warmedOnce && isAuthenticated()) {
    warmedOnce = true
    warmNext(typeof to.name === 'string' ? to.name : null)
  }
  if (typeof document === 'undefined') return
  const page = to.meta.titleKey ? t(to.meta.titleKey) : ''
  document.title = page ? `${page} · ${t('app.name')}` : t('app.name')
})
