// Navigation rail (DESIGN_APPROVAL 1.1). Order is approved by the user; icons come from @element-plus/icons-vue
// (already installed with Element Plus, named imports only, so unused icons are tree-shaken).
// Restored to the original five-group arrangement (overview / operations / goals / catalog / settings) plus a local-only
// Tools group placed directly before Settings; the anomaly route is a legitimate shortcut in both Overview and Operations
// (groupOfNavRoute prefers the clicked group).
import type { Component } from 'vue'
import {
  Box,
  Aim,
  ChatDotRound,
  Calendar,
  Coin,
  Compass,
  Connection,
  CopyDocument,
  Cpu,
  DataAnalysis,
  DataBoard,
  Download,
  Files,
  Flag,
  Goods,
  HomeFilled,
  Key,
  Monitor,
  Odometer,
  OfficeBuilding,
  Operation,
  Search,
  Service,
  CollectionTag,
  Setting,
  Shop,
  TakeawayBox,
  Timer,
  Tools,
  TrendCharts,
  Trophy,
  User,
  Van,
  View,
  Warning,
} from '@element-plus/icons-vue'
import type { MessageKey } from '../i18n'

export interface NavItem {
  routeName: string
  labelKey: MessageKey
  /** Icon shown in the expanded and the collapsed rail (and the mobile drawer). */
  icon: Component
  /** Dynamic child list rendered under this item in the expanded rail and the mobile drawer. */
  children?: 'operationsProjects'
}

/** A real nested level inside a group (e.g. Settings > MCP services): its own icon and label, items indented below it. */
export interface NavSubgroup {
  labelKey: MessageKey
  icon: Component
  items: NavItem[]
}

export type NavEntry = NavItem | NavSubgroup

export interface NavGroup {
  labelKey: MessageKey
  icon: Component
  /** A single top-level entry without a group heading (Overview), so its name is not shown twice. */
  standalone?: boolean
  entries: NavEntry[]
}

export function isNavSubgroup(entry: NavEntry): entry is NavSubgroup {
  return 'items' in entry
}

export const NAVIGATION: readonly NavGroup[] = [
  {
    labelKey: 'nav.group.overview',
    icon: HomeFilled,
    entries: [
      { routeName: 'overview', labelKey: 'nav.overview', icon: HomeFilled },
      { routeName: 'products', labelKey: 'nav.products', icon: Goods },
      { routeName: 'overview-anomalies', labelKey: 'nav.anomalies', icon: Warning },
    ],
  },
  {
    labelKey: 'nav.group.operations',
    icon: Operation,
    entries: [
      // The dynamic project list stays directly under the dashboard item.
      { routeName: 'operations', labelKey: 'nav.operations', icon: DataBoard, children: 'operationsProjects' },
      {
        labelKey: 'nav.salesGroup',
        icon: TrendCharts,
        items: [
          { routeName: 'sales', labelKey: 'nav.sales', icon: TrendCharts },
          { routeName: 'sales-order-time', labelKey: 'nav.orderTime', icon: Timer },
        ],
      },
      { routeName: 'adv-campaigns', labelKey: 'nav.campaigns', icon: Aim },
      {
        labelKey: 'nav.group.inventory',
        icon: Box,
        items: [
          { routeName: 'domestic-inventory', labelKey: 'nav.domesticInventory', icon: OfficeBuilding },
          { routeName: 'fba-inventory', labelKey: 'nav.fbaInventory', icon: TakeawayBox },
          { routeName: 'inventory-aging', labelKey: 'nav.inventoryAging', icon: Timer },
          { routeName: 'fba-transit', labelKey: 'nav.fbaTransit', icon: Van },
        ],
      },
      { routeName: 'daily-review', labelKey: 'nav.dailyReview', icon: Compass },
      { routeName: 'business-diagnostics', labelKey: 'nav.businessDiagnostics', icon: DataAnalysis },
      { routeName: 'business-analysis', labelKey: 'nav.businessAnalysis', icon: TrendCharts },
      { routeName: 'business-agent', labelKey: 'agent.nav.chat', icon: ChatDotRound },
      { routeName: 'category-research', labelKey: 'agent.nav.categoryResearch', icon: Search },
      { routeName: 'product-research', labelKey: 'agent.nav.productResearch', icon: CollectionTag },
      { routeName: 'voc-analysis', labelKey: 'agent.nav.vocAnalysis', icon: DataAnalysis },
      { routeName: 'overview-anomalies', labelKey: 'nav.anomalies', icon: Warning },
      { routeName: 'promotion-calendar', labelKey: 'promo.title', icon: Calendar },
      // Browser-collected competitor monitor (shop / ASIN / keyword); separate from the existing competitor monitoring module.
      { routeName: 'amazon-monitor', labelKey: 'amz.nav', icon: View },
      { routeName: 'product-reviews', labelKey: 'nav.group.afterSales', icon: Service },
    ],
  },
  {
    // Goal management: the existing /goals/performance page (route `performance-goals`), restored to the rail.
    labelKey: 'nav.group.goals',
    icon: Trophy,
    entries: [{ routeName: 'performance-goals', labelKey: 'nav.performanceGoals', icon: Flag }],
  },
  {
    labelKey: 'nav.group.catalog',
    icon: Files,
    entries: [
      { routeName: 'listings', labelKey: 'nav.listings', icon: Goods },
      { routeName: 'shops', labelKey: 'nav.shops', icon: Shop },
      // Sales personnel allocation: an independent finance-spreadsheet module (docs/sales-personnel-contract.md).
      { routeName: 'sales-personnel', labelKey: 'sp.nav', icon: User },
    ],
  },
  {
    // Local-only utilities (no backend, no API); currently the single Word Repeater page.
    labelKey: 'nav.group.tools',
    icon: Tools,
    entries: [{ routeName: 'tools-word-repeater', labelKey: 'tools.wordRepeater.title', icon: CopyDocument }],
  },
  {
    labelKey: 'nav.group.settings',
    icon: Setting,
    entries: [
      {
        labelKey: 'nav.group.platform',
        icon: Connection,
        items: [
          { routeName: 'data', labelKey: 'nav.data', icon: Coin },
          { routeName: 'mcp', labelKey: 'nav.mcp', icon: Monitor },
          { routeName: 'collection', labelKey: 'nav.collection', icon: Download },
        ],
      },
      {
        // Shared MCP services: global keys and central runs/usage (SHARED_SERVICES_DESIGN.md 2).
        labelKey: 'nav.group.mcpServices',
        icon: Cpu,
        items: [
          { routeName: 'mcp-credentials', labelKey: 'nav.mcpCredentials', icon: Key },
          { routeName: 'mcp-activity', labelKey: 'nav.mcpActivity', icon: Odometer },
        ],
      },
      { routeName: 'model-settings', labelKey: 'models.title', icon: Key },
    ],
  },
]
