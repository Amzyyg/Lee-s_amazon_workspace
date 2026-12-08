// ERP routes: URLs and defaults stay stable; section metadata follows the business-domain sidebar.
import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router'
import { installAuthGuard } from '../auth/guard'
import { t, type MessageKey } from '../i18n'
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

const routes: RouteRecordRaw[] = [
  { path: '/', redirect: { name: 'adv-campaigns' } },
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
    // Agent workspace (docs/agent/M1-CONTRACT.md): own /api/agent/* service. Both routes are standalone (no ERP shell);
    // the workbench exposes a single "Agent" nav entry (agent-chat) and settings is reached from inside the workspace.
    path: '/agent/settings',
    name: 'agent-settings',
    component: () => import('../views/agent/AgentSettingsView.vue'),
    meta: { titleKey: 'agent.settings.title', sectionKey: 'nav.group.operations', navRoute: 'agent-chat', standalone: true },
  },
  {
    // Workflow Library + Task Workspace (docs/agent/WORKFLOW-WORKSPACE-API.md): own /api/agent/workflows/* routes, standalone like
    // settings and reached from inside the Agent navigation. One route (optional task id) so the library and a task share one view.
    path: '/agent/workflows/:taskId?',
    name: 'agent-workflows',
    component: () => import('../views/agent/AgentWorkflowView.vue'),
    meta: { titleKey: 'agent.chat.title', sectionKey: 'nav.group.operations', navRoute: 'agent-chat', standalone: true },
  },
  {
    path: '/agent',
    name: 'agent-chat',
    component: () => import('../views/agent/AgentChatView.vue'),
    meta: { titleKey: 'agent.chat.title', sectionKey: 'nav.group.operations', standalone: true },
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

export const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes,
  scrollBehavior: () => ({ top: 0 }),
})

// Old cockpit deep links naming one ASIN (?acct&mkt&asin) open the full ASIN page; registered before the auth guard so a
// login redirect keeps the final target. The cockpit (and its dashboard request) never mounts for such a link.
router.beforeEach((to) => (to.name === 'business-diagnostics' ? (legacyAsinRedirect(to.query) ?? true) : true))

installAuthGuard(router)

router.afterEach((to) => {
  if (typeof document === 'undefined') return
  const page = to.meta.titleKey ? t(to.meta.titleKey) : ''
  document.title = page ? `${page} · ${t('app.name')}` : t('app.name')
})
