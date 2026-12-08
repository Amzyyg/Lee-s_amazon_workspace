// Detail state of ONE selected ASIN of one exact shop and day (Daily Operating Review workspace).
//  - open(scope) loads GET /daily-review/asin (stored mart data only); nothing else is requested automatically.
//  - loadChain() is the ONE explicit "Load advertising chain" action: campaign budgets → the SELECTED campaign's targets →
//    the SELECTED target's search terms. Without a selection the first returned valid drill is selected; it never fans out
//    over every campaign or target. selectCampaign(drill) / loadTerms(drill) change the selection and load only that level
//    (a campaign change also loads the first valid target's terms). Ids always come from a RETURNED drill (api/dailyReview.ts
//    drillQuery) plus this module's own exact source account.
//  - Every settled reply becomes a bundle keyed by its request identity; deeper replies AUGMENT the graph and never erase
//    another branch of the SELECTED scope. Choosing another campaign / target drops the replies of the old downstream scope
//    at once. A newer request of the same level aborts the older one (useRequest tickets); a reply that arrives after the
//    scope changed is dropped by the generation check; an identical request already in flight or already loaded is not repeated.
import { computed, shallowRef, type ComputedRef, type ShallowRef } from 'vue'
import { adQueryKey, campaignQuery, drillQuery, fetchDrAdvertising, fetchDrAsin } from '../../api/dailyReview'
import { useRequest, type RequestHandle } from '../../composables/useRequest'
import type { DrAdQuery, DrAsinQuery, DrDrill, DrResponse } from '../../types/dailyReview'
import { mergeBundles, type DrBundle, type DrBundleLevel, type DrGraph } from './drGraph'

export interface DrDetailFetchers {
  asin: (query: DrAsinQuery, signal: AbortSignal) => Promise<DrResponse>
  advertising: (query: DrAdQuery, signal: AbortSignal) => Promise<DrResponse>
}

export interface DrDetail {
  scope: ShallowRef<DrAsinQuery | null>
  asin: RequestHandle<DrAsinQuery, DrResponse>
  campaign: RequestHandle<DrAdQuery, DrResponse>
  target: RequestHandle<DrAdQuery, DrResponse>
  term: RequestHandle<DrAdQuery, DrResponse>
  bundles: ShallowRef<DrBundle[]>
  graph: ComputedRef<DrGraph>
  /** Exact identity of the campaign / target whose evidence is currently shown (null = none chosen). */
  targetQuery: ShallowRef<DrAdQuery | null>
  termQuery: ShallowRef<DrAdQuery | null>
  open: (scope: DrAsinQuery) => Promise<void>
  close: () => void
  /** Level-only load of the campaign budgets (no selection). */
  loadCampaigns: () => Promise<void>
  /** Explicit chain load: campaigns → selected (else first valid) campaign's targets → selected (else first valid) target's terms. */
  loadChain: () => Promise<void>
  /** Select a campaign row: loads its targets, then the first valid target's terms. false when the drill has no stable id. */
  selectCampaign: (drill: DrDrill | null) => Promise<boolean>
  /** Level-only load of one campaign's targets (exact restore from the URL); no automatic term selection. */
  loadTargets: (drill: DrDrill | null) => Promise<boolean>
  /** Select a target row: loads exactly its search terms. false when the drill has no stable id. */
  loadTerms: (drill: DrDrill | null) => Promise<boolean>
  retryTargets: () => Promise<void>
  retryTerms: () => Promise<void>
  bundleOf: (level: DrBundleLevel, query?: DrAdQuery | null) => DrBundle | null
}

export const scopeKeyOf = (scope: DrAsinQuery): string =>
  JSON.stringify([scope.sourceAccount, scope.marketId, scope.endDate, scope.displayCurrency, scope.asin.trim().toUpperCase()])

export function bundleKey(level: DrBundleLevel, query: DrAdQuery | null): string {
  return level === 'asin' || query === null ? level : `${level}:${adQueryKey(query)}`
}

export function useDailyReviewDetail(fetchers: DrDetailFetchers = { asin: fetchDrAsin, advertising: fetchDrAdvertising }): DrDetail {
  const scope = shallowRef<DrAsinQuery | null>(null)
  const asin = useRequest(fetchers.asin)
  const campaign = useRequest(fetchers.advertising)
  const target = useRequest(fetchers.advertising)
  const term = useRequest(fetchers.advertising)
  const bundles = shallowRef<DrBundle[]>([])
  const targetQuery = shallowRef<DrAdQuery | null>(null)
  const termQuery = shallowRef<DrAdQuery | null>(null)
  let generation = 0
  let currentKey = ''
  /** The request of each level that is running right now (a repeated identical call joins it instead of re-requesting). */
  const inflight = new Map<DrBundleLevel, { key: string; promise: Promise<void> }>()

  const graph = computed(() => mergeBundles(bundles.value))

  function addBundle(bundle: DrBundle): void {
    // Same identity (retry / re-read) replaces its own bundle only; every other branch stays.
    bundles.value = [...bundles.value.filter((entry) => entry.key !== bundle.key), bundle]
  }

  function settle<P>(handle: RequestHandle<P, DrResponse>, params: P, level: DrBundleLevel, key: string): Promise<void> {
    const running = inflight.get(level)
    if (running?.key === key) return running.promise
    if (bundles.value.some((entry) => entry.key === key)) return Promise.resolve()
    const ticket = generation
    let promise: Promise<void> = Promise.resolve()
    promise = (async () => {
      try {
        await handle.run(params)
        if (ticket !== generation) return
        // Only the reply to exactly these params counts (a newer request of the same level may have replaced it).
        if (handle.dataParams.value !== params || handle.data.value === null) return
        addBundle({ key, level, response: handle.data.value })
      } finally {
        if (inflight.get(level)?.promise === promise) inflight.delete(level)
      }
    })()
    inflight.set(level, { key, promise })
    return promise
  }

  function dropBundles(levels: readonly DrBundleLevel[], keep: string | null): void {
    bundles.value = bundles.value.filter((entry) => !levels.includes(entry.level) || entry.key === keep)
  }

  function clear(): void {
    generation++
    inflight.clear()
    for (const handle of [asin, campaign, target, term]) handle.reset()
    bundles.value = []
    targetQuery.value = null
    termQuery.value = null
  }

  async function open(next: DrAsinQuery): Promise<void> {
    const key = scopeKeyOf(next)
    if (key === currentKey && scope.value !== null) return
    clear()
    currentKey = key
    scope.value = { ...next }
    await settle(asin, scope.value, 'asin', bundleKey('asin', null))
  }

  function close(): void {
    clear()
    currentKey = ''
    scope.value = null
  }

  async function loadCampaigns(): Promise<void> {
    if (scope.value === null) return
    const query = campaignQuery(scope.value)
    await settle(campaign, query, 'campaign', bundleKey('campaign', query))
  }

  async function loadTargetsQuery(query: DrAdQuery): Promise<void> {
    // Another campaign: everything below it (its targets, its search terms, their graph nodes) is cleared immediately.
    if (targetQuery.value === null || adQueryKey(targetQuery.value) !== adQueryKey(query)) {
      term.reset()
      termQuery.value = null
      targetQuery.value = query
      dropBundles(['target', 'searchTerm'], null)
    }
    await settle(target, query, 'target', bundleKey('target', query))
  }

  async function loadTermsQuery(query: DrAdQuery): Promise<void> {
    if (termQuery.value === null || adQueryKey(termQuery.value) !== adQueryKey(query)) {
      termQuery.value = query
      dropBundles(['searchTerm'], null)
    }
    await settle(term, query, 'searchTerm', bundleKey('searchTerm', query))
  }

  async function loadTargets(drill: DrDrill | null): Promise<boolean> {
    if (scope.value === null) return false
    const query = drillQuery(scope.value, drill)
    if (query === null || query.level !== 'target') return false
    await loadTargetsQuery(query)
    return true
  }

  async function loadTerms(drill: DrDrill | null): Promise<boolean> {
    if (scope.value === null) return false
    const query = drillQuery(scope.value, drill)
    if (query === null || query.level !== 'searchTerm') return false
    await loadTermsQuery(query)
    return true
  }

  /** The first row of a returned `targets` table that carries a stable search-term drill (the unallocated remainder never does). */
  function firstTermDrill(bundle: DrBundle): DrDrill | null {
    const current = scope.value
    if (current === null) return null
    const table = bundle.response.tables.find((entry) => entry.id === 'targets')
    return table?.rows.find((row) => drillQuery(current, row.drill)?.level === 'searchTerm')?.drill ?? null
  }

  async function selectCampaignQuery(query: DrAdQuery): Promise<void> {
    const ticket = generation
    await loadTargetsQuery(query)
    // Superseded by another campaign / scope, or failed (the error stays visible on the target level): no terms are chosen.
    if (ticket !== generation || targetQuery.value === null || adQueryKey(targetQuery.value) !== adQueryKey(query)) return
    const loaded = bundles.value.find((entry) => entry.key === bundleKey('target', query))
    if (!loaded || termQuery.value !== null) return
    const first = firstTermDrill(loaded)
    if (first !== null) await loadTerms(first)
  }

  async function selectCampaign(drill: DrDrill | null): Promise<boolean> {
    if (scope.value === null) return false
    const query = drillQuery(scope.value, drill)
    if (query === null || query.level !== 'target') return false
    await selectCampaignQuery(query)
    return true
  }

  async function loadChain(): Promise<void> {
    const current = scope.value
    if (current === null) return
    const ticket = generation
    await loadCampaigns()
    if (ticket !== generation) return
    const loaded = bundles.value.find((entry) => entry.level === 'campaign')
    if (!loaded) return // the campaign error stays visible on its level
    const rows = loaded.response.tables.find((entry) => entry.id === 'budget')?.rows ?? []
    const chosen = targetQuery.value
    const kept = chosen === null ? null : rows.find((row) => {
      const query = drillQuery(current, row.drill)
      return query?.level === 'target' && adQueryKey(query) === adQueryKey(chosen)
    })
    const pick = kept ?? rows.find((row) => drillQuery(current, row.drill)?.level === 'target')
    if (pick) await selectCampaign(pick.drill)
  }

  async function retryTargets(): Promise<void> {
    if (targetQuery.value !== null) await selectCampaignQuery(targetQuery.value)
  }

  async function retryTerms(): Promise<void> {
    if (termQuery.value !== null) await loadTermsQuery(termQuery.value)
  }

  function bundleOf(level: DrBundleLevel, query?: DrAdQuery | null): DrBundle | null {
    const key = level === 'asin' || level === 'campaign' ? (level === 'asin' ? 'asin' : bundles.value.find((entry) => entry.level === 'campaign')?.key ?? '') : query ? bundleKey(level, query) : ''
    return bundles.value.find((entry) => entry.key === key) ?? null
  }

  return { scope, asin, campaign, target, term, bundles, graph, targetQuery, termQuery, open, close, loadCampaigns, loadChain, selectCampaign, loadTargets, loadTerms, retryTargets, retryTerms, bundleOf }
}
