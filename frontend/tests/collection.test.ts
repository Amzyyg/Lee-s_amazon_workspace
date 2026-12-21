import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { createPinia, setActivePinia } from 'pinia'
import { t } from '../src/i18n'
import { useCollectionStore } from '../src/stores/collection'
import type { CollectionCapabilityKey } from '../src/types/collection'
import { armFirstPageRequest, isFirstPageRequestPending, noteFirstPageRequestDispatched } from '../src/api/http'
import { itemBody, jsonResponse, listBody, stubFetch, type StubCall } from './helpers'

const KEY: CollectionCapabilityKey = 'recentTwoDayAdsSales'

interface ServerState {
  capabilities: Array<Record<string, unknown>>
  latestRuns: Array<Record<string, unknown>>
  backfill: { active: boolean; description: string | null } | null
  start: (call: StubCall) => Response
}

const capability = (overrides: Record<string, unknown> = {}) => ({
  capabilityKey: KEY,
  label: 'Synthetic label',
  windowDescription: 'synthetic window',
  available: true,
  unavailableReason: null,
  activeRunId: null,
  ...overrides,
})

const run = (overrides: Record<string, unknown> = {}) => ({
  runId: 'SYN-R1',
  capabilityKey: KEY,
  state: 'queued',
  progress: null,
  requestedAt: null,
  startedAt: null,
  finishedAt: null,
  errorSummary: null,
  warnings: [],
  ...overrides,
})

let restore: (() => void) | null = null
let server: ServerState
let calls: StubCall[] = []

beforeEach(() => {
  setActivePinia(createPinia())
  server = {
    capabilities: [capability()],
    latestRuns: [],
    backfill: null,
    start: () => jsonResponse(itemBody(run(), { capabilityKey: KEY })),
  }
  const stub = stubFetch((call) => {
    if (call.method === 'POST' && call.url.endsWith('/collection/runs')) return server.start(call)
    if (call.url.includes('/collection/runs')) return jsonResponse(listBody(server.latestRuns, { page: 1, pageSize: 50 }))
    return jsonResponse(
      itemBody({ capabilities: server.capabilities, latestRuns: server.latestRuns, backfill: server.backfill, checkedAt: null }, {}),
    )
  })
  restore = stub.restore
  calls = stub.calls
})

afterEach(() => {
  restore?.()
  restore = null
})

describe('collection start gating (AC-COL-05..10)', () => {
  it('is disabled with a visible reason until the server capability is known', () => {
    const store = useCollectionStore()
    const gate = store.startGate(KEY)
    assert.equal(gate.disabled, true)
    assert.equal(gate.reason, t('capability.checking'))
  })

  it('is enabled only when the server declares the task available and idle', async () => {
    const store = useCollectionStore()
    await store.refresh()
    assert.deepEqual(store.startGate(KEY), { disabled: false, reason: null })
  })

  it('shows the server-provided reason when unavailable, e.g. initial backfill (AC-COL-08)', async () => {
    server.capabilities = [capability({ available: false, unavailableReason: 'initial backfill is running' })]
    server.backfill = { active: true, description: 'collecting the latest 60 days' }
    const store = useCollectionStore()
    await store.refresh()
    assert.deepEqual(store.startGate(KEY), { disabled: true, reason: 'initial backfill is running' })
    assert.equal(store.snapshot?.backfill?.active, true)
    assert.equal(store.summary.kind, 'backfill')
  })

  it('is disabled when the task is not declared by the server', async () => {
    server.capabilities = []
    const store = useCollectionStore()
    await store.refresh()
    assert.equal(store.startGate(KEY).reason, t('capability.notDeclared'))
  })

  it('does not allow starting an active run again (AC-COL-07)', async () => {
    server.capabilities = [capability({ activeRunId: 'SYN-R9' })]
    server.latestRuns = [run({ runId: 'SYN-R9', state: 'running', progress: '0.4' })]
    const store = useCollectionStore()
    await store.refresh()
    assert.equal(store.startGate(KEY).disabled, true)
    assert.equal(store.startGate(KEY).reason, t('collection.gate.active'))
    await store.requestRun(KEY)
    assert.equal(calls.some((call) => call.method === 'POST'), false)
    assert.equal(store.summary.kind, 'active')
  })
})

describe('collection start requests', () => {
  it('sends only the capability key (no command, job id, window or credential)', async () => {
    const store = useCollectionStore()
    await store.refresh()
    await store.requestRun(KEY)
    const post = calls.find((call) => call.method === 'POST')
    assert.deepEqual(post?.body, { capabilityKey: KEY })
  })

  it('keeps the task active after an accepted start even if the status does not list the run yet', async () => {
    const store = useCollectionStore()
    await store.refresh()
    await store.requestRun(KEY)
    assert.equal(store.startGate(KEY).disabled, true)
    assert.equal(store.startGate(KEY).reason, t('collection.gate.active'))
    assert.equal(store.latestRun(KEY)?.runId, 'SYN-R1')
    // A second click does not send a second request.
    await store.requestRun(KEY)
    assert.equal(calls.filter((call) => call.method === 'POST').length, 1)
  })

  it('hands over to the server status once it lists the run, and allows a new start after it finished', async () => {
    const store = useCollectionStore()
    await store.refresh()
    await store.requestRun(KEY)

    server.latestRuns = [run({ state: 'running', progress: '0.5' })]
    await store.refresh()
    assert.equal(store.latestRun(KEY)?.state, 'running')
    assert.equal(store.startGate(KEY).disabled, true)

    server.latestRuns = [run({ state: 'succeeded', progress: '1', finishedAt: '2026-01-02T03:04:05Z' })]
    await store.refresh()
    assert.equal(store.latestRun(KEY)?.state, 'succeeded')
    assert.deepEqual(store.startGate(KEY), { disabled: false, reason: null })
  })

  it('treats a network failure/timeout as an unconfirmed launch, not a failure (AC-COL-07)', async () => {
    server.start = () => {
      throw new TypeError('socket hang up')
    }
    const store = useCollectionStore()
    await store.refresh()
    await store.requestRun(KEY)
    assert.equal(store.isUnconfirmed(KEY), true)
    assert.equal(store.startErrors[KEY], undefined)
    assert.equal(store.startGate(KEY).reason, t('collection.gate.unconfirmed'))
  })

  it('releases the unconfirmed hold when the re-checked status shows the run is active', async () => {
    server.start = () => {
      throw new TypeError('socket hang up')
    }
    const store = useCollectionStore()
    await store.refresh()
    await store.requestRun(KEY)
    assert.equal(store.isUnconfirmed(KEY), true)

    server.capabilities = [capability({ activeRunId: 'SYN-R2' })]
    server.latestRuns = [run({ runId: 'SYN-R2', state: 'running' })]
    await store.refresh()
    assert.equal(store.isUnconfirmed(KEY), false)
    assert.equal(store.startGate(KEY).reason, t('collection.gate.active'))
  })

  it('shows a definite server rejection as a start error (not as unconfirmed)', async () => {
    server.start = () => jsonResponse({ title: 'A run is already active' }, 409)
    const store = useCollectionStore()
    await store.refresh()
    await store.requestRun(KEY)
    assert.equal(store.isUnconfirmed(KEY), false)
    assert.equal(store.startErrors[KEY]?.status, 409)
    assert.equal(store.startErrors[KEY]?.reason, 'A run is already active')
  })

  it('an unavailable status endpoint is an explicit unavailable summary, never idle', async () => {
    restore?.()
    const stub = stubFetch(() => jsonResponse({ unavailableReason: 'collection API not deployed' }, 503))
    restore = stub.restore
    const store = useCollectionStore()
    await store.refresh()
    assert.equal(store.summary.kind, 'unavailable')
    assert.equal(store.startGate(KEY).disabled, true)
  })
})


// ================================================================ shared poll scheduling (first-page gate)
describe('shared status poll scheduling', () => {
  const wait = async (): Promise<void> => { for (let i = 0; i < 4; i += 1) await new Promise((resolve) => setTimeout(resolve, 20)) }
  const statusReads = (): StubCall[] => calls.filter((call) => call.url.includes('/collection/status'))

  it('waits for the page\'s own first request, then reads the status once for both subscribers', async () => {
    noteFirstPageRequestDispatched('/api/synthetic-reset')
    armFirstPageRequest()
    const store = useCollectionStore()
    store.startPolling()
    store.startPolling()
    await wait()
    assert.equal(statusReads().length, 0, 'no background read while the page gate is still armed')
    noteFirstPageRequestDispatched('/api/sales/rows')
    await wait()
    assert.equal(statusReads().length, 1, 'one initial status read for the shared start, not one per subscriber')
    store.stopPolling()
    store.stopPolling()
  })

  it('sends nothing when the shell exited before the deferred start ran', async () => {
    noteFirstPageRequestDispatched('/api/synthetic-reset')
    armFirstPageRequest()
    const store = useCollectionStore()
    store.startPolling()
    store.stopPolling()
    noteFirstPageRequestDispatched('/api/sales/rows')
    await wait()
    assert.equal(statusReads().length, 0, 'the last subscriber left before the deferred start')
  })

  it('keeps the gate armed for auth traffic and for the status read itself', () => {
    armFirstPageRequest()
    noteFirstPageRequestDispatched('/api/auth/session')
    noteFirstPageRequestDispatched('/api/collection/status')
    assert.equal(isFirstPageRequestPending(), true)
    noteFirstPageRequestDispatched('/api/advertising/campaigns')
    assert.equal(isFirstPageRequestPending(), false)
  })
})
