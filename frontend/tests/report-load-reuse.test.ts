// Focused offline checks of two loading-path fixes (synthetic data only; no network, browser or backend):
//  1. Campaign detail: a completed report answer is re-verified on tab revisit. Only an identical in-flight query is
//     joined. Refresh/Apply, scope, identity, paging and failure protection are retained. The REAL watcher runs over
//     REAL useRequest handles, with no previous result exposed while the fresh read is pending.
//  2. Daily review restore: the targets and search-term reads named by the URL start together, in a fixed order, through the
//     REAL useDailyReviewDetail composable; replaced scope/campaign replies are dropped and the click chain stays sequential.
// Passing tests do NOT prove real API or data readiness.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { computed, effectScope, nextTick, ref } from 'vue'
import { useRequest } from '../src/composables/useRequest'
import type { DrAdQuery, DrAsinQuery, DrDrill, DrResponse } from '../src/types/dailyReview'
import type { ReportKind, ReportRequest } from '../src/types/adsWorkflow'
import { createReportRunGate, useReportLoader } from '../src/views/advertising/detail/useReportLoader'
import campaignDetailSource from '../src/views/advertising/CampaignDetailView.vue?raw'
import type { DrRestore } from '../src/views/dailyReview/drCodec'
import drWorkspaceSource from '../src/views/dailyReview/DrWorkspace.vue?raw'
import { restoreAdDrill } from '../src/views/dailyReview/restoreDrill'
import { useDailyReviewDetail } from '../src/views/dailyReview/useDailyReviewDetail'

const flush = async (): Promise<void> => {
  for (let i = 0; i < 4; i += 1) {
    await Promise.resolve()
    await nextTick()
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
  }
}

// ---------------------------------------------------------------- 1. campaign detail report loader

interface ReportCall {
  params: ReportRequest
  signal: AbortSignal
  resolve: (value: string) => void
  reject: (error: unknown) => void
}
type Tab = 'adGroups' | 'targets' | 'searchTerms'

function harness() {
  const scope = effectScope()
  return scope.run(() => {
    const calls: Record<Tab, ReportCall[]> = { adGroups: [], targets: [], searchTerms: [] }
    const handleOf = (tab: Tab) =>
      useRequest<ReportRequest, string>(
        (params, signal) =>
          new Promise<string>((resolve, reject) => {
            calls[tab].push({ params, signal, resolve, reject })
            signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })
          }),
      )
    const handles = { adGroups: handleOf('adGroups'), targets: handleOf('targets'), searchTerms: handleOf('searchTerms') }
    const tab = ref<Tab>('adGroups')
    const page = ref(1)
    const campaign = ref('c-1')
    const revision = ref(0)
    const valid = ref(true)
    const request = computed<ReportRequest | null>(() =>
      valid.value
        ? {
            address: { marketId: 'm-1', campaignId: campaign.value, startDate: '2026-10-01', endDate: '2026-10-07', displayCurrency: 'original' },
            report: tab.value,
            adGroupId: null,
            targetFamily: null,
            targetId: null,
            aggregate: false,
            sort: null,
            page: page.value,
            pageSize: 50,
          }
        : null,
    )
    // Same mapping as CampaignDetailView.
    const loader = useReportLoader({
      request: () => request.value,
      revision: () => revision.value,
      handleFor: (report: ReportKind) => (report === 'adGroups' ? handles.adGroups : report === 'targets' ? handles.targets : handles.searchTerms),
    })
    return { scope, calls, handles, tab, page, campaign, revision, valid, loader }
  })!
}

const counts = (h: ReturnType<typeof harness>): number[] => [h.calls.adGroups.length, h.calls.targets.length, h.calls.searchTerms.length]

describe('campaign detail: report tab revisit with an exact key', () => {
  it('re-reads completed tabs on revisit and hides their old result until the fresh request succeeds', async () => {
    const h = harness()
    await flush()
    assert.deepEqual(counts(h), [1, 0, 0])
    h.calls.adGroups[0]!.resolve('groups-1')
    await flush()

    h.tab.value = 'targets'
    await flush()
    assert.deepEqual(counts(h), [1, 1, 0])
    h.calls.targets[0]!.resolve('targets-1')
    await flush()

    h.tab.value = 'adGroups'
    await flush()
    assert.deepEqual(counts(h), [2, 1, 0], 'completed ad groups are verified again')
    assert.equal(h.handles.adGroups.data.value, null, 'old groups are not shown while waiting')
    assert.equal(h.handles.adGroups.phase.value, 'loading')
    h.calls.adGroups[1]!.resolve('groups-fresh')
    await flush()
    assert.equal(h.handles.adGroups.data.value, 'groups-fresh')
    h.tab.value = 'targets'
    await flush()
    assert.deepEqual(counts(h), [2, 2, 0], 'completed targets are verified again')
    assert.equal(h.handles.targets.data.value, null, 'old targets are not shown while waiting')
    h.calls.targets[1]!.resolve('targets-fresh')
    await flush()
    assert.equal(h.handles.targets.data.value, 'targets-fresh')
    h.scope.stop()
  })

  it('joins a still-loading request on revisit instead of sending a second one, and the answer still lands', async () => {
    const h = harness()
    await flush()
    h.tab.value = 'targets'
    await flush()
    h.tab.value = 'adGroups'
    await flush()
    assert.deepEqual(counts(h), [1, 1, 0])
    assert.equal(h.handles.adGroups.phase.value, 'loading')
    h.calls.adGroups[0]!.resolve('groups-late')
    await flush()
    assert.equal(h.handles.adGroups.data.value, 'groups-late')
    assert.equal(h.handles.adGroups.phase.value, 'success')
    h.scope.stop()
  })

  it('re-runs a tab whose last request failed (retry semantics) and a tab that was never loaded', async () => {
    const h = harness()
    await flush()
    h.calls.adGroups[0]!.reject(new Error('SYN boom'))
    await flush()
    assert.equal(h.handles.adGroups.phase.value, 'error')
    assert.equal(h.handles.adGroups.data.value, null, 'a failure never invents data')

    h.tab.value = 'searchTerms'
    await flush()
    assert.deepEqual(counts(h), [1, 0, 1], 'first visit of another tab sends')
    h.tab.value = 'adGroups'
    await flush()
    assert.deepEqual(counts(h), [2, 0, 1], 'the failed tab is requested again on revisit')
    h.calls.adGroups[1]!.resolve('groups-ok')
    await flush()
    assert.equal(h.handles.adGroups.data.value, 'groups-ok')
    assert.equal(h.handles.adGroups.error.value, null)
    h.scope.stop()
  })

  it('a refresh / Apply revision re-runs the active tab, and an older revision is never reused on a later revisit', async () => {
    const h = harness()
    await flush()
    h.calls.adGroups[0]!.resolve('groups-1')
    await flush()
    h.revision.value++
    await flush()
    assert.deepEqual(counts(h), [2, 0, 0], 'same request, new revision: sent again')
    h.calls.adGroups[1]!.resolve('groups-2')
    await flush()

    h.tab.value = 'targets'
    await flush()
    h.calls.targets[0]!.resolve('targets-1')
    await flush()
    h.revision.value++ // refresh while another tab is active: only that tab is re-read now
    await flush()
    assert.deepEqual(counts(h), [2, 2, 0])
    h.tab.value = 'adGroups'
    await flush()
    assert.deepEqual(counts(h), [3, 2, 0], 'ad groups held an older revision: it is re-read')
    h.scope.stop()
  })

  it('does not reuse an answer of another page, campaign or an identity that was reset; superseded replies are dropped', async () => {
    const h = harness()
    await flush()
    h.calls.adGroups[0]!.resolve('page-1')
    await flush()
    h.tab.value = 'targets'
    await flush()
    h.calls.targets[0]!.resolve('targets-p1')
    await flush()
    h.page.value = 2 // page change while another tab is active
    await flush()
    h.tab.value = 'adGroups'
    await flush()
    assert.deepEqual(counts(h), [2, 2, 0], 'another page is requested')
    assert.equal(h.calls.adGroups[1]!.params.page, 2)

    // A newer request of the same tab aborts the older one; the old reply can never become the held data.
    h.page.value = 3
    await flush()
    assert.equal(h.calls.adGroups.length, 3)
    assert.equal(h.calls.adGroups[1]!.signal.aborted, true)
    h.calls.adGroups[1]!.resolve('page-2-late')
    h.calls.adGroups[2]!.resolve('page-3')
    await flush()
    assert.equal(h.handles.adGroups.data.value, 'page-3')

    // The identity (campaign) is part of the key; clear() models the page's reset on another campaign.
    h.campaign.value = 'c-2'
    await flush()
    assert.equal(h.calls.adGroups.length, 4)
    h.calls.adGroups[3]!.resolve('c2-p3')
    await flush()
    h.loader.clear()
    h.tab.value = 'targets'
    await flush()
    h.tab.value = 'adGroups'
    await flush()
    assert.equal(h.calls.adGroups.length, 5, 'after clear() the same key is sent again')
    h.scope.stop()
  })

  it('sends nothing while the page has no valid report request', async () => {
    const h = harness()
    h.valid.value = false
    await flush()
    h.tab.value = 'targets'
    await flush()
    assert.deepEqual(counts(h), [1, 0, 0], 'only the initial valid request existed; an invalid scope adds none')
    h.scope.stop()
  })

  it('gate unit: only identical in-flight requests skip; success/idle/error and changed keys verify again', () => {
    const gate = createReportRunGate()
    assert.equal(gate.claim('targets', 'k1', 'idle'), true)
    assert.equal(gate.claim('targets', 'k1', 'success'), true)
    assert.equal(gate.claim('targets', 'k1', 'loading'), false)
    assert.equal(gate.claim('targets', 'k1', 'error'), true)
    assert.equal(gate.claim('targets', 'k1', 'idle'), true)
    assert.equal(gate.claim('targets', 'k2', 'success'), true)
    assert.equal(gate.claim('targets', 'k1', 'success'), true, 'an older key never matches again')
    assert.equal(gate.claim('searchTerms', 'k1', 'success'), true, 'keys are per report')
    gate.clear()
    assert.equal(gate.claim('targets', 'k1', 'success'), true)
  })

  it('is wired into the real page: one loader, cleared on a new campaign identity, header gate untouched', () => {
    assert.ok(campaignDetailSource.includes('const reportLoader = useReportLoader({'))
    assert.ok(campaignDetailSource.includes('request: () => currentReport.value'))
    assert.ok(campaignDetailSource.includes('revision: () => revision.value'))
    assert.ok(/function resetLocal\(\): void \{\s*reportLoader\.clear\(\)/.test(campaignDetailSource))
    assert.ok(!campaignDetailSource.includes('activeHandle.value.run('), 'no second watcher starts reports directly')
    assert.ok(campaignDetailSource.includes('if (valid.value) void detail.run(address.value)'), 'header existence gate is unchanged')
  })
})

// ---------------------------------------------------------------- 2. daily review restore

const SCOPE: DrAsinQuery = { sourceAccount: 'acct-a', marketId: 'm1', endDate: '2026-11-04', displayCurrency: 'original', asin: 'B0SYN1' }
const node = (id: string, lane = 'advertising') => ({ id, lane, title: id, state: 'clear', detail: '', parents: [], operands: [], tableIds: [], action: null })
const fake = (ids: string[], lane = 'advertising'): DrResponse => ({ nodes: ids.map((id) => node(id, lane)), tables: [], warnings: [] }) as unknown as DrResponse
const R: DrRestore = { node: '', ad: 'SP', camp: 'c-1', grp: 'g-1', fam: 'keyword', tgt: 't-1' }

interface AdCall {
  query: DrAdQuery
  resolve: (value: DrResponse) => void
  reject: (error: unknown) => void
}
function setup() {
  const calls: AdCall[] = []
  const detail = useDailyReviewDetail({
    asin: async () => fake(['S0'], 'sales'),
    advertising: (query: DrAdQuery) =>
      new Promise<DrResponse>((resolve, reject) => {
        calls.push({ query, resolve, reject })
      }),
  })
  return { calls, detail }
}
const levels = (calls: AdCall[]): string[] => calls.map((call) => `${call.query.level}:${call.query.campaignId ?? ''}:${call.query.targetId ?? ''}`)
const nodeIds = (detail: ReturnType<typeof setup>['detail']): string[] => detail.graph.value.nodes.map((entry) => entry.node.id)
const drillOf = (campaignId: string): DrDrill => ({ level: 'target', adType: 'SP', campaignId, adGroupId: null, targetFamily: null, targetId: null }) as unknown as DrDrill

describe('daily review restore: fully specified URL ids load targets and search terms together', () => {
  it('starts campaign, target and search-term reads at once (no wait for the targets reply) in a fixed order', async () => {
    const { calls, detail } = setup()
    await detail.open(SCOPE)
    const done = restoreAdDrill(detail, R)
    assert.deepEqual(levels(calls), ['campaign::', 'target:c-1:', 'searchTerm:c-1:t-1'], 'all three were sent before any reply')
    assert.equal(detail.targetQuery.value?.campaignId, 'c-1')
    assert.equal(detail.termQuery.value?.targetId, 't-1', 'the selection set by the terms call survives the targets reset')
    calls[0]!.resolve(fake(['CAMP']))
    calls[1]!.resolve(fake(['T:c-1']))
    calls[2]!.resolve(fake(['TERM:t-1']))
    await done
    assert.deepEqual(nodeIds(detail).sort(), ['CAMP', 'S0', 'T:c-1', 'TERM:t-1'].sort())
    assert.equal(calls.length, 3, 'nothing is requested twice')
  })

  it('shows every level whichever reply lands first (terms before targets before campaigns)', async () => {
    const { calls, detail } = setup()
    await detail.open(SCOPE)
    const done = restoreAdDrill(detail, R)
    calls[2]!.resolve(fake(['TERM:t-1']))
    await flush()
    assert.deepEqual(nodeIds(detail).sort(), ['S0', 'TERM:t-1'].sort())
    calls[1]!.resolve(fake(['T:c-1']))
    calls[0]!.resolve(fake(['CAMP']))
    await done
    assert.deepEqual(nodeIds(detail).sort(), ['CAMP', 'S0', 'T:c-1', 'TERM:t-1'].sort())
    assert.equal(detail.termQuery.value?.targetId, 't-1')
  })

  it('the targets reset runs first: an earlier campaign\'s downstream state is cleared, the restored selection is kept', async () => {
    const { calls, detail } = setup()
    await detail.open(SCOPE)
    const first = detail.loadTargets({ level: 'target', adType: 'SP', campaignId: 'c-0', adGroupId: null, targetFamily: null, targetId: null } as unknown as DrDrill)
    calls[0]!.resolve(fake(['T:c-0']))
    await first
    const terms = detail.loadTerms({ level: 'searchTerm', adType: 'SP', campaignId: 'c-0', adGroupId: 'g-0', targetFamily: 'keyword', targetId: 't-0' } as unknown as DrDrill)
    calls[1]!.resolve(fake(['TERM:t-0']))
    await terms
    assert.ok(nodeIds(detail).includes('T:c-0') && nodeIds(detail).includes('TERM:t-0'))

    const done = restoreAdDrill(detail, R)
    assert.ok(!nodeIds(detail).includes('T:c-0') && !nodeIds(detail).includes('TERM:t-0'), 'old campaign nodes leave at once')
    assert.equal(detail.targetQuery.value?.campaignId, 'c-1')
    assert.equal(detail.termQuery.value?.targetId, 't-1')
    calls[2]!.resolve(fake(['CAMP']))
    calls[3]!.resolve(fake(['T:c-1']))
    calls[4]!.resolve(fake(['TERM:t-1']))
    await done
    assert.deepEqual(nodeIds(detail).sort(), ['CAMP', 'S0', 'T:c-1', 'TERM:t-1'].sort())
  })

  it('drops late replies of a replaced scope', async () => {
    const { calls, detail } = setup()
    await detail.open(SCOPE)
    const done = restoreAdDrill(detail, R)
    await detail.open({ ...SCOPE, displayCurrency: 'CNY' })
    assert.equal(detail.targetQuery.value, null)
    assert.equal(detail.termQuery.value, null)
    for (const call of calls) call.resolve(fake([`LATE:${call.query.level}`]))
    await done
    assert.deepEqual(nodeIds(detail), ['S0'], 'only the new scope\'s own ASIN reply is shown')
  })

  it('drops late replies of a campaign replaced by a click while the restore was in flight', async () => {
    const { calls, detail } = setup()
    await detail.open(SCOPE)
    const done = restoreAdDrill(detail, R)
    const second = detail.selectCampaign(drillOf('c-2'))
    assert.equal(detail.termQuery.value, null, 'the restored term selection is cleared by the new campaign')
    assert.equal(detail.targetQuery.value?.campaignId, 'c-2')
    calls[2]!.resolve(fake(['TERM:t-1']))
    calls[1]!.resolve(fake(['T:c-1']))
    await flush()
    assert.ok(!nodeIds(detail).includes('T:c-1') && !nodeIds(detail).includes('TERM:t-1'), 'old campaign replies are ignored')
    calls[3]!.resolve(fake(['T:c-2']))
    calls[0]!.resolve(fake(['CAMP']))
    await Promise.all([done, second])
    assert.deepEqual(nodeIds(detail).sort(), ['CAMP', 'S0', 'T:c-2'].sort())
  })

  it('requests only what the URL fully specifies; a half-specified search-term level is not guessed', async () => {
    const cases: Array<[string, DrRestore, string[]]> = [
      ['no campaign', { ...R, camp: '' }, []],
      ['no ad type', { ...R, ad: '' }, []],
      ['blank campaign id', { ...R, camp: '  ' }, ['campaign::']],
      ['no group', { ...R, grp: '' }, ['campaign::', 'target:c-1:']],
      ['no family', { ...R, fam: '' }, ['campaign::', 'target:c-1:']],
      ['no target', { ...R, tgt: '' }, ['campaign::', 'target:c-1:']],
      ['blank target', { ...R, tgt: ' ' }, ['campaign::', 'target:c-1:']],
    ]
    for (const [label, restore, expected] of cases) {
      const { calls, detail } = setup()
      await detail.open(SCOPE)
      const done = restoreAdDrill(detail, restore)
      for (const call of calls) call.resolve(fake([`N:${call.query.level}`]))
      await done
      assert.deepEqual(levels(calls), expected, label)
    }
  })

  it('a failed targets read keeps its own error and does not block the search terms (and vice versa)', async () => {
    const a = setup()
    await a.detail.open(SCOPE)
    const doneA = restoreAdDrill(a.detail, R)
    a.calls[1]!.reject(new Error('SYN targets boom'))
    a.calls[0]!.resolve(fake(['CAMP']))
    a.calls[2]!.resolve(fake(['TERM:t-1']))
    await doneA
    assert.equal(a.detail.target.phase.value, 'error')
    assert.notEqual(a.detail.target.error.value, null)
    assert.ok(nodeIds(a.detail).includes('TERM:t-1'))
    assert.ok(!a.detail.bundles.value.some((bundle) => bundle.level === 'target'), 'no substitute target data')

    const b = setup()
    await b.detail.open(SCOPE)
    const doneB = restoreAdDrill(b.detail, R)
    b.calls[0]!.resolve(fake(['CAMP']))
    b.calls[1]!.resolve(fake(['T:c-1']))
    b.calls[2]!.reject(new Error('SYN terms boom'))
    await doneB
    assert.equal(b.detail.term.phase.value, 'error')
    assert.ok(nodeIds(b.detail).includes('T:c-1'))
    assert.ok(!b.detail.bundles.value.some((bundle) => bundle.level === 'searchTerm'))
    // The terms level can be retried on its own and requests exactly that query.
    void b.detail.retryTerms()
    assert.equal(levels(b.calls).at(-1), 'searchTerm:c-1:t-1')
  })

  it('keeps the click chain sequential: the targets read waits for the campaign reply', async () => {
    const { calls, detail } = setup()
    await detail.open(SCOPE)
    const chain = detail.loadChain()
    assert.deepEqual(levels(calls), ['campaign::'], 'nothing below the campaign list is requested before it answers')
    calls[0]!.resolve({ nodes: [], tables: [], warnings: [] } as unknown as DrResponse)
    await chain
    assert.deepEqual(levels(calls), ['campaign::'], 'an answer without a drillable campaign selects nothing')
  })

  it('is wired into the real workspace: one helper call replaces the sequential awaits', () => {
    assert.ok(drWorkspaceSource.includes('await restoreAdDrill(detail, r)'))
    assert.ok(!drWorkspaceSource.includes('await detail.loadTargets('))
    assert.ok(!drWorkspaceSource.includes('await detail.loadTerms('))
  })
})
