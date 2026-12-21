// Test-only bootstrap: registers every on-demand dictionary slice before a test file's own imports evaluate.
// Loaded with `node --import` by tests/run.mjs for every suite except route-i18n, which deliberately runs without it to
// prove the router loads what a route needs. Shell, nav, route titles, shared parity, auth and Agent text are already
// eager in src/i18n/index.ts at import time.
import { loadMessageFamilies, type MessageFamily } from '../src/i18n'

/** Every lazy slice, in the application's own order. */
export const ALL_MESSAGE_FAMILIES: readonly MessageFamily[] = [
  'advertising', 'sales', 'inventory', 'catalog', 'platform', 'collection',
  'parityAdvertising', 'paritySales', 'parityInventory', 'parityOverview', 'parityCollection',
  'operations', 'competitor', 'sharedServices', 'models', 'promotions',
  'anomalies', 'jev', 'diagnostics', 'goals', 'aging', 'dailyReview',
  'fbaDistribution', 'fbaWorkspace', 'domesticWorkspace', 'overviewWorkspace',
  'salesPersonnel', 'amazonMonitor', 'tools', 'products',
]

await loadMessageFamilies(ALL_MESSAGE_FAMILIES)
