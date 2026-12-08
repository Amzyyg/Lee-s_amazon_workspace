// NON-DESIGN data contract proposal. Paths are proposals for parent approval (DQ-02).
// The parent may rename paths here without any design change. POST "/query" endpoints are read-only.

const enc = encodeURIComponent

export const endpoints = {
  capabilities: '/capabilities',

  overview: {
    query: '/overview/query',
  },

  data: {
    catalog: '/data/datasets',
    dataset: (datasetId: string) => `/data/datasets/${enc(datasetId)}`,
    schema: (datasetId: string) => `/data/datasets/${enc(datasetId)}/schema`,
    preview: (datasetId: string) => `/data/datasets/${enc(datasetId)}/preview`,
  },

  ads: {
    options: '/ads/options',
    overview: '/ads/overview/query',
    campaigns: '/ads/campaigns/query',
    categorySummaries: '/ads/categories/query',
    categoryCampaigns: (category: string) => `/ads/categories/${enc(category)}/campaigns/query`,
    campaignDetail: (marketId: string, campaignId: string) => `/ads/campaigns/${enc(marketId)}/${enc(campaignId)}`,
    campaignSubset: (marketId: string, campaignId: string, subset: string) =>
      `/ads/campaigns/${enc(marketId)}/${enc(campaignId)}/${enc(subset)}`,
    usageEvidence: (marketId: string, campaignId: string) =>
      `/ads/campaigns/${enc(marketId)}/${enc(campaignId)}/usage-evidence`,
    budgetUsage: (marketId: string, campaignId: string) =>
      `/ads/campaigns/${enc(marketId)}/${enc(campaignId)}/budget-usage`,
    sections: '/ads/campaigns/sections/query',
    report: (marketId: string, campaignId: string, report: string) =>
      `/ads/campaigns/${enc(marketId)}/${enc(campaignId)}/${enc(report)}`,
    searchTermWindows: (marketId: string, campaignId: string) =>
      `/ads/campaigns/${enc(marketId)}/${enc(campaignId)}/searchTerms/windows`,
    global: (marketId: string, campaignId: string) =>
      `/ads/campaigns/${enc(marketId)}/${enc(campaignId)}/global`,
    keywordPicks: (marketId: string, campaignId: string) =>
      `/ads/campaigns/${enc(marketId)}/${enc(campaignId)}/keyword-picks`,
    keywordOptions: '/ads/keyword-options',
    asinOptions: '/ads/terms/asin-options',
    // JEV search-term judgement: options and lookup are pure reads (no provider); only POST judge calls the configured
    // JEV provider, and only from an explicit user action.
    jevOptions: '/ads/jev/options',
    jevLookup: '/ads/jev/lookup',
    jevJudge: '/ads/jev/judge',
    termGroups: '/ads/terms/groups/query',
    termItems: '/ads/terms/items/query',
    simulation: (simulationType: string) => `/ads/simulations/${enc(simulationType)}`,
  },

  sales: {
    options: '/sales/options',
    query: (source: string) => `/sales/${enc(source)}/query`,
  },

  fbaInventory: {
    options: '/inventory/fba/options',
    query: (mode: string) => `/inventory/fba/${enc(mode)}/query`,
    row: (mode: string) => `/inventory/fba/${enc(mode)}/row`,
  },

  inventoryAging: {
    query: '/inventory/aging',
  },

  domesticInventory: {
    options: '/inventory/domestic/options',
    query: '/inventory/domestic/query',
    skus: '/inventory/domestic/skus',
  },

  productReviews: {
    options: '/product-reviews/options',
    query: (source: string) => `/product-reviews/${enc(source)}/query`,
    visualization: '/product-reviews/visualization',
    products: '/product-reviews/products',
    row: (source: string) => `/product-reviews/${enc(source)}/row`,
  },

  listings: {
    options: '/listings/options',
    list: '/listings',
    item: (listingId: string) => `/listings/${enc(listingId)}`,
    group: (listingId: string) => `/listings/${enc(listingId)}/group`,
  },

  shops: {
    options: '/shops/options',
    list: '/shops',
  },

  // Operations Dashboard (docs/operations-dashboard.md section 4). Every path except POST runs is a pure local read or a
  // configuration write; none of them contacts a provider or Qinglong.
  operations: {
    options: '/operations/options',
    projects: '/operations/projects',
    project: (projectId: string) => `/operations/projects/${enc(projectId)}`,
    scope: (projectId: string, siteCode: string) => `/operations/scopes/${enc(projectId)}/${enc(siteCode)}`,
    keywords: (projectId: string, siteCode: string) => `/operations/scopes/${enc(projectId)}/${enc(siteCode)}/keywords`,
    keyword: (keywordId: string) => `/operations/keywords/${enc(keywordId)}`,
    primaryProvider: (projectId: string, siteCode: string) =>
      `/operations/scopes/${enc(projectId)}/${enc(siteCode)}/primary-provider`,
    marketTrafficQuery: '/operations/market-traffic/query',
    /** POST only: the scoped manual refresh. History is central (sharedServices.runs). */
    runs: '/operations/runs',
  },

  // Top100 (backend/Modules/Top100Queries.cs). Only refresh and run stop reach a provider/scheduler; everything else is local.
  top100: {
    config: (projectId: string, siteCode: string) => `/operations/top100/config/${enc(projectId)}/${enc(siteCode)}`,
    refresh: '/operations/top100/refresh',
    stopRun: (runId: string) => `/operations/top100/runs/${enc(runId)}/stop`,
    snapshots: '/operations/top100/snapshots',
    snapshot: (snapshotId: string) => `/operations/top100/snapshots/${enc(snapshotId)}`,
  },

  // Shared MCP services (docs/operations-shared-services.md 4): global credential rings and central history.
  // No path takes a project or site for key management; every read is local.
  sharedServices: {
    options: '/shared-services/options',
    credentials: '/shared-services/credentials',
    credential: (credentialId: string) => `/shared-services/credentials/${enc(credentialId)}`,
    runs: '/shared-services/runs',
    usage: '/shared-services/usage',
    /** Current-month provider summary (B2): no filter or query parameter. */
    usageMonthlySummary: '/shared-services/usage/monthly-summary',
  },

  collection: {
    status: '/collection/status',
    runs: '/collection/runs',
    run: (runId: string) => `/collection/runs/${enc(runId)}`,
    /** Read-only collection health (B3): never contacts the scheduler. */
    health: '/collection/health',
  },
} as const

/**
 * Capability keys the UI gates simulation actions on (server-owned flags from GET /capabilities).
 * Collection actions are gated by CollectionCapability in the collection status response instead,
 * so there is exactly one source of truth per action.
 */
export type CapabilityKey =
  | 'ads.sim.queryCompare'
  | 'ads.sim.singleSearchTermRemoval'
  | 'ads.sim.batchSearchTermRemoval'
  | 'ads.sim.batchTargetRemoval'
