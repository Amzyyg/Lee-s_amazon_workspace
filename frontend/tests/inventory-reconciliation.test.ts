// Offline contract & composable tests for inventory reconciliation and SKU/warehouse evidence.
// All payloads are synthetic (matching InventoryReconciliationQueries.cs & InventoryEvidenceQueries.cs); no network or DB.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { effectScope, nextTick, ref } from 'vue'
import {
  fetchInventoryEvidence,
  hasStableOrderLineKey,
  parseInventoryEvidenceResponse,
  type PurchaseEvidenceRow,
} from '../src/api/inventoryEvidence'
import { ApiError } from '../src/api/http'
import {
  fetchReconciliation,
  fetchReconciliationPage,
  isExactReconciliationToken,
  isValidReconciliationKey,
  MAX_RECONCILIATION_PAGE_KEYS,
  parseReconciliationResponse,
  type ReconciliationGroup,
  type ReconciliationKey,
  type ReconciliationKind,
} from '../src/api/inventoryReconciliation'
import { useInventoryReconciliation } from '../src/views/inventory/useInventoryReconciliation'
import { hangingResponse, jsonResponse, sleep, stubFetch } from './helpers'

type Json = Record<string, unknown>

async function flush(): Promise<void> {
  await nextTick()
  await sleep(0)
  await nextTick()
}

function domesticStages(over: Json = {}): Json {
  return {
    orderedQuantity: '10',
    deliveredQuantity: '4',
    receivedQuantity: '2',
    undeliveredQuantity: '6',
    deliveredNotReceivedQuantity: '2',
    ...over,
  }
}

function fbaStages(over: Json = {}): Json {
  return {
    pendingShipment: '0',
    shippedNotArrived: '5',
    arrivedNotReceived: '3',
    unknownStage: null,
    overReceived: '0',
    closedShortage: '0',
    closedOverReceived: '0',
    ...over,
  }
}

function reconRow(kind: ReconciliationKind, groupBy: ReconciliationGroup, over: Json = {}): Json {
  return {
    sourceAccount: 'SYN-A1',
    warehouseId: groupBy === 'sku' ? null : kind === 'fba' ? '21' : 'SYN-W1',
    sku: 'SYN-SKU-1',
    unit: 'pcs',
    stockMissing: false,
    stockAt: '2030-01-01T00:00:00Z',
    evidenceAt: '2030-01-01T01:00:00Z',
    evidenceRows: 1,
    missingHeaderRows: 0,
    incompleteRows: 0,
    unknownStatusRows: 0,
    cancelledRows: 0,
    gaps: [],
    erpQuantity: '10',
    observedQuantity: '6',
    difference: '4',
    positiveGap: '4',
    excess: '0',
    ...(kind === 'domestic' ? domesticStages() : fbaStages()),
    ...over,
  }
}

function reconUnit(kind: ReconciliationKind, over: Json = {}): Json {
  return {
    unit: 'pcs',
    unitState: 'single',
    stockKeys: 1,
    unmatchedKeys: 0,
    evidenceRows: 1,
    incompleteRows: 0,
    erpQuantity: '10',
    observedQuantity: '6',
    difference: '4',
    positiveGap: '4',
    excess: '0',
    ...(kind === 'domestic' ? domesticStages() : fbaStages()),
    ...over,
  }
}

function reconResponse(kind: ReconciliationKind, groupBy: ReconciliationGroup, rows: Json[] = [reconRow(kind, groupBy)], over: Json = {}): Json {
  return {
    kind,
    groupBy,
    coverage: 'observedOnly',
    total: rows.length,
    page: 1,
    pageSize: 100,
    summary: {
      stockKeys: rows.length,
      unmatchedKeys: 0,
      evidenceRows: rows.length,
      incompleteRows: 0,
      erpQuantity: '10',
      observedQuantity: '6',
      difference: '4',
      positiveGap: '4',
      excess: '0',
      ...(kind === 'domestic' ? domesticStages() : fbaStages()),
      byUnit: [reconUnit(kind)],
      unitState: 'single',
      unit: 'pcs',
      stockAt: '2030-01-01T00:00:00Z',
      evidenceAt: '2030-01-01T01:00:00Z',
      missingHeaderRows: 0,
      unknownStatusRows: 0,
      cancelledRows: 0,
      documentOnlyKeys: 0,
      documentOnlyRows: 0,
      unmappedRows: 0,
      gaps: [],
    },
    rows,
    ...over,
  }
}

describe('inventory reconciliation adapter (exact page keys, missing vs zero, SKU vs warehouse)', () => {
  it('validates exact tokens and page keys for domestic SKU, domestic warehouse and FBA warehouse', () => {
    assert.equal(isExactReconciliationToken('SYN-A1'), true)
    assert.equal(isExactReconciliationToken(' SYN-A1'), false)
    assert.equal(isExactReconciliationToken(''), false)
    assert.equal(isExactReconciliationToken('a\nb'), false)
    assert.equal(isExactReconciliationToken('x'.repeat(201)), false)

    assert.equal(isValidReconciliationKey('domestic', 'sku', { sourceAccount: 'SYN-A1', warehouseId: null, sku: 'SYN-SKU-1' }), true)
    assert.equal(isValidReconciliationKey('domestic', 'sku', { sourceAccount: 'SYN-A1', warehouseId: 'SYN-W1', sku: 'SYN-SKU-1' }), false)
    assert.equal(isValidReconciliationKey('domestic', 'warehouse', { sourceAccount: 'SYN-A1', warehouseId: 'SYN-W1', sku: 'SYN-SKU-1' }), true)
    assert.equal(isValidReconciliationKey('domestic', 'warehouse', { sourceAccount: 'SYN-A1', warehouseId: null, sku: 'SYN-SKU-1' }), false)
    assert.equal(isValidReconciliationKey('fba', 'sku', { sourceAccount: 'SYN-A1', warehouseId: null, sku: 'SYN-SKU-1' }), false)
    assert.equal(isValidReconciliationKey('fba', 'warehouse', { sourceAccount: 'SYN-A1', warehouseId: '21', sku: 'SYN-SKU-1' }), true)
    assert.equal(isValidReconciliationKey('fba', 'warehouse', { sourceAccount: 'SYN-A1', warehouseId: '99', sku: 'SYN-SKU-1' }), false)
  })

  it('rejects invalid page requests before transport and sends exact POST /api/inventory/reconciliation/page bodies', async () => {
    const net = stubFetch((call) => {
      const body = call.body as { kind: ReconciliationKind; groupBy: ReconciliationGroup }
      return jsonResponse(reconResponse(body.kind, body.groupBy))
    })
    const signal = new AbortController().signal
    try {
      await assert.rejects(
        () => fetchReconciliationPage({ kind: 'domestic', groupBy: 'sku', keys: [] }, signal),
        (err: unknown) => err instanceof ApiError && err.status === 400,
      )
      await assert.rejects(
        () => fetchReconciliationPage({ kind: 'fba', groupBy: 'sku', keys: [{ sourceAccount: 'SYN-A1', warehouseId: null, sku: 'S1' }] }, signal),
        (err: unknown) => err instanceof ApiError && err.status === 400,
      )
      await assert.rejects(
        () => fetchReconciliationPage({ kind: 'domestic', groupBy: 'sku', keys: [{ sourceAccount: 'SYN-A1', warehouseId: 'W1', sku: 'S1' }] }, signal),
        (err: unknown) => err instanceof ApiError && err.status === 400,
      )
      await assert.rejects(
        () => fetchReconciliationPage({ kind: 'fba', groupBy: 'warehouse', keys: [{ sourceAccount: 'SYN-A1', warehouseId: '99', sku: 'S1' }] }, signal),
        (err: unknown) => err instanceof ApiError && err.status === 400,
      )
      const tooMany = Array.from({ length: MAX_RECONCILIATION_PAGE_KEYS + 1 }, (_, i) => ({
        sourceAccount: 'SYN-A1', warehouseId: null, sku: `SYN-${i}`,
      }))
      await assert.rejects(
        () => fetchReconciliationPage({ kind: 'domestic', groupBy: 'sku', keys: tooMany }, signal),
        (err: unknown) => err instanceof ApiError && err.status === 400,
      )
      assert.equal(net.calls.length, 0)

      const res = await fetchReconciliationPage(
        { kind: 'domestic', groupBy: 'sku', keys: [{ sourceAccount: 'SYN-A1', warehouseId: null, sku: 'SYN-SKU-1' }] },
        signal,
      )
      assert.equal(net.calls.length, 1)
      assert.equal(net.calls[0]!.method, 'POST')
      assert.equal(new URL(net.calls[0]!.url, 'http://test.invalid').pathname, '/api/inventory/reconciliation/page')
      assert.deepEqual(net.calls[0]!.body, {
        kind: 'domestic',
        groupBy: 'sku',
        keys: [{ sourceAccount: 'SYN-A1', warehouseId: null, sku: 'SYN-SKU-1' }],
      })
      assert.equal(res.rows[0]!.warehouseId, null)
    } finally {
      net.restore()
    }
  })

  it('distinguishes missing null values from explicit zero and rejects mixed-kind or wrong-grain payloads', async () => {
    const raw = reconResponse('domestic', 'sku', [
      reconRow('domestic', 'sku', {
        unit: null,
        stockMissing: true,
        stockAt: null,
        evidenceAt: null,
        erpQuantity: '0',
        observedQuantity: null,
        difference: null,
        positiveGap: '0',
        excess: null,
        ...domesticStages({ orderedQuantity: '0', deliveredQuantity: null, receivedQuantity: '0', undeliveredQuantity: null, deliveredNotReceivedQuantity: null }),
        gaps: ['missingHeader', 'missingWarehouse'],
      }),
    ], {
      summary: {
        ...(reconResponse('domestic', 'sku').summary as Json),
        unitState: 'missing',
        unit: null,
        erpQuantity: null,
        observedQuantity: null,
        difference: null,
        positiveGap: null,
        excess: null,
        byUnit: [reconUnit('domestic', { unit: null, unitState: 'missing', erpQuantity: null, observedQuantity: null })],
      },
    })
    const parsed = parseReconciliationResponse(raw, 'domestic', 'sku')
    assert.equal(parsed.rows[0]!.erpQuantity, '0')
    assert.equal(parsed.rows[0]!.observedQuantity, null)
    assert.equal(parsed.rows[0]!.positiveGap, '0')
    assert.equal(parsed.rows[0]!.excess, null)
    assert.equal(parsed.rows[0]!.orderedQuantity, '0')
    assert.equal(parsed.rows[0]!.deliveredQuantity, null)
    assert.equal(parsed.rows[0]!.pendingShipment, null)
    assert.equal(parsed.summary.unitState, 'missing')
    assert.equal(parsed.summary.byUnit[0]!.unit, null)

    assert.throws(() => parseReconciliationResponse(reconResponse('domestic', 'sku', [reconRow('domestic', 'sku', { warehouseId: 'SYN-W1' })]), 'domestic', 'sku'))
    assert.throws(() => parseReconciliationResponse(reconResponse('domestic', 'warehouse', [reconRow('domestic', 'warehouse', { warehouseId: null })]), 'domestic', 'warehouse'))
    assert.throws(() => parseReconciliationResponse(reconResponse('fba', 'warehouse', [reconRow('fba', 'warehouse', { warehouseId: '99' })]), 'fba', 'warehouse'))
    assert.throws(() => parseReconciliationResponse(reconResponse('domestic', 'sku', [reconRow('domestic', 'sku', { erpQuantity: 0 })]), 'domestic', 'sku'))
    assert.throws(() => parseReconciliationResponse(reconResponse('domestic', 'sku', [reconRow('domestic', 'sku', { pendingShipment: '1' })]), 'domestic', 'sku'))
    assert.throws(() => parseReconciliationResponse(reconResponse('fba', 'warehouse', [reconRow('fba', 'warehouse', { orderedQuantity: '1' })]), 'fba', 'warehouse'))
    assert.throws(() => parseReconciliationResponse(reconResponse('fba', 'warehouse'), 'domestic', 'warehouse'))

    const net = stubFetch(() => jsonResponse(reconResponse('domestic', 'sku')))
    try {
      await fetchReconciliation({ kind: 'domestic', groupBy: 'sku', gapsOnly: true, page: 2, pageSize: 25 }, new AbortController().signal)
      const url = new URL(net.calls[0]!.url, 'http://test.invalid')
      assert.equal(url.pathname, '/api/inventory/reconciliation')
      assert.equal(url.searchParams.get('kind'), 'domestic')
      assert.equal(url.searchParams.get('groupBy'), 'sku')
      assert.equal(url.searchParams.get('gapsOnly'), 'true')
      assert.equal(url.searchParams.has('warehouseId'), false)
    } finally {
      net.restore()
    }
  })
})

describe('useInventoryReconciliation (dedup, chunking, cancel, stale, state reset)', () => {
  it('deduplicates keys, filters invalid keys, skips refetch for identical key lists and chunks >100 keys', async () => {
    const net = stubFetch((call) => {
      const body = call.body as { kind: ReconciliationKind; groupBy: ReconciliationGroup; keys: ReconciliationKey[] }
      const rows = body.keys.map((k) => reconRow(body.kind, body.groupBy, {
        sourceAccount: k.sourceAccount,
        warehouseId: k.warehouseId,
        sku: k.sku,
        observedQuantity: '0',
        positiveGap: null,
      }))
      return jsonResponse(reconResponse(body.kind, body.groupBy, rows))
    })
    const groupBy = ref<ReconciliationGroup>('sku')
    const keys = ref<ReconciliationKey[]>([
      { sourceAccount: 'SYN-A1', warehouseId: null, sku: 'SYN-1' },
      { sourceAccount: 'SYN-A1', warehouseId: null, sku: 'SYN-1' },
      { sourceAccount: 'SYN-A1', warehouseId: 'SYN-W1', sku: 'BAD-WH' },
      { sourceAccount: ' SYN-A1', warehouseId: null, sku: 'BAD-SPACE' },
    ])
    const scope = effectScope()
    try {
      const state = scope.run(() => useInventoryReconciliation('domestic', () => groupBy.value, () => [...keys.value]))!
      await flush()
      assert.equal(net.calls.length, 1)
      assert.deepEqual((net.calls[0]!.body as { keys: ReconciliationKey[] }).keys, [
        { sourceAccount: 'SYN-A1', warehouseId: null, sku: 'SYN-1' },
      ])
      const found = state.find({ sourceAccount: 'SYN-A1', warehouseId: null, sku: 'SYN-1' })
      assert.equal(found?.observedQuantity, '0')
      assert.equal(found?.positiveGap, null)
      assert.equal(state.find({ sourceAccount: 'SYN-A1', warehouseId: 'SYN-W1', sku: 'SYN-1' }), undefined)

      // New array reference with identical valid keys must not refetch.
      keys.value = [{ sourceAccount: 'SYN-A1', warehouseId: null, sku: 'SYN-1' }]
      await flush()
      assert.equal(net.calls.length, 1)

      // 125 unique keys split into 100 + 25.
      keys.value = Array.from({ length: 125 }, (_, i) => ({
        sourceAccount: 'SYN-A1', warehouseId: null, sku: `SYN-CHUNK-${i}`,
      }))
      await flush()
      assert.equal(net.calls.length, 3)
      const chunkLengths = net.calls.slice(1).map((c) => (c.body as { keys: ReconciliationKey[] }).keys.length).sort((a, b) => b - a)
      assert.deepEqual(chunkLengths, [100, 25])
      assert.equal(state.find({ sourceAccount: 'SYN-A1', warehouseId: null, sku: 'SYN-CHUNK-0' })?.sku, 'SYN-CHUNK-0')
      assert.equal(state.find({ sourceAccount: 'SYN-A1', warehouseId: null, sku: 'SYN-CHUNK-124' })?.sku, 'SYN-CHUNK-124')
      assert.equal(state.find({ sourceAccount: 'SYN-A1', warehouseId: null, sku: 'SYN-1' }), undefined)
    } finally {
      scope.stop()
      net.restore()
    }
  })

  it('aborts in-flight reads, clears state immediately on grain/key change, ignores stale responses and resets on empty keys', async () => {
    const pending: Array<{ resolve: (res: Response) => void; body: { groupBy: ReconciliationGroup; keys: ReconciliationKey[] } }> = []
    const aborted: number[] = []
    const originalFetch = globalThis.fetch
    let callIndex = 0
    globalThis.fetch = ((_input: unknown, init?: { body?: unknown; signal?: AbortSignal }) => {
      const idx = callIndex++
      const body = JSON.parse(String(init?.body)) as { groupBy: ReconciliationGroup; keys: ReconciliationKey[] }
      return new Promise<Response>((resolve, reject) => {
        const signal = init?.signal
        const onAbort = (): void => {
          aborted.push(idx)
          reject(new DOMException('Aborted', 'AbortError'))
        }
        if (signal?.aborted) return onAbort()
        signal?.addEventListener('abort', onAbort, { once: true })
        pending.push({
          resolve: (res) => {
            signal?.removeEventListener('abort', onAbort)
            resolve(res)
          },
          body,
        })
      })
    }) as typeof fetch

    const groupBy = ref<ReconciliationGroup>('sku')
    const keys = ref<ReconciliationKey[]>([{ sourceAccount: 'SYN-A1', warehouseId: null, sku: 'SYN-OLD' }])
    const scope = effectScope()
    try {
      const state = scope.run(() => useInventoryReconciliation('domestic', () => groupBy.value, () => keys.value))!
      assert.equal(state.loading.value, true)
      pending[0]!.resolve(jsonResponse(reconResponse('domestic', 'sku', [
        reconRow('domestic', 'sku', { sku: 'SYN-OLD', erpQuantity: '12' }),
      ])))
      await flush()
      assert.equal(state.loading.value, false)
      assert.equal(state.find({ sourceAccount: 'SYN-A1', warehouseId: null, sku: 'SYN-OLD' })?.erpQuantity, '12')

      // Switch to warehouse grain: old SKU row must clear immediately before new read finishes.
      groupBy.value = 'warehouse'
      keys.value = [{ sourceAccount: 'SYN-A1', warehouseId: 'SYN-W1', sku: 'SYN-SLOW' }]
      await nextTick()
      assert.equal(pending[0]!.body.groupBy, 'sku')
      assert.equal(pending[1]!.body.groupBy, 'warehouse')
      assert.equal(state.loading.value, true)
      assert.equal(state.find({ sourceAccount: 'SYN-A1', warehouseId: null, sku: 'SYN-OLD' }), undefined)

      // Late-resolving response body whose fetch already settled before superseding keys arrive.
      let releaseStaleJson: ((value: unknown) => void) | null = null
      pending[1]!.resolve({
        ok: true,
        status: 200,
        json: () => new Promise((resolve) => { releaseStaleJson = resolve }),
      } as unknown as Response)
      await flush()

      // Change keys while request #1 is in-flight: request #1 must abort and never populate state.
      keys.value = [{ sourceAccount: 'SYN-A1', warehouseId: 'SYN-W1', sku: 'SYN-NEW' }]
      await nextTick()
      assert.equal(aborted.length, 0)
      assert.equal(state.error.value, null)

      pending[2]!.resolve(jsonResponse(reconResponse('domestic', 'warehouse', [
        reconRow('domestic', 'warehouse', { warehouseId: 'SYN-W1', sku: 'SYN-NEW', erpQuantity: '7' }),
      ])))
      await flush()
      // Now release stale request #1's JSON payload after request #2 already committed.
      releaseStaleJson!(reconResponse('domestic', 'warehouse', [
        reconRow('domestic', 'warehouse', { warehouseId: 'SYN-W1', sku: 'SYN-SLOW', erpQuantity: '99' }),
      ]))
      await flush()
      assert.equal(state.error.value, null)
      assert.equal(state.find({ sourceAccount: 'SYN-A1', warehouseId: 'SYN-W1', sku: 'SYN-NEW' })?.erpQuantity, '7')
      assert.equal(state.find({ sourceAccount: 'SYN-A1', warehouseId: 'SYN-W1', sku: 'SYN-SLOW' }), undefined)

      // In-flight fetch abort when keys change before response headers arrive.
      keys.value = [{ sourceAccount: 'SYN-A1', warehouseId: 'SYN-W1', sku: 'SYN-ABORTED' }]
      await nextTick()
      keys.value = [{ sourceAccount: 'SYN-A1', warehouseId: 'SYN-W1', sku: 'SYN-FINAL' }]
      await nextTick()
      assert.deepEqual(aborted, [3])
      pending[4]!.resolve(jsonResponse(reconResponse('domestic', 'warehouse', [
        reconRow('domestic', 'warehouse', { warehouseId: 'SYN-W1', sku: 'SYN-FINAL', erpQuantity: '3' }),
      ])))
      await flush()
      assert.equal(state.find({ sourceAccount: 'SYN-A1', warehouseId: 'SYN-W1', sku: 'SYN-FINAL' })?.erpQuantity, '3')

      // Empty keys: resets state without issuing a network call.
      keys.value = []
      await flush()
      assert.equal(callIndex, 5)
      assert.equal(state.loading.value, false)
      assert.equal(state.error.value, null)
      assert.equal(state.find({ sourceAccount: 'SYN-A1', warehouseId: 'SYN-W1', sku: 'SYN-NEW' }), undefined)
    } finally {
      scope.stop()
      globalThis.fetch = originalFetch
    }
  })
})

describe('useInventoryReconciliation (error, retry, unmount abort) and inventoryEvidence SKU vs warehouse', () => {
  it('surfaces errors, recovers on retry, and aborts in-flight work on scope disposal', async () => {
    let attempt = 0
    const net = stubFetch(() => {
      attempt += 1
      if (attempt === 1) return jsonResponse({ title: 'Inventory reconciliation is unavailable.' }, 503)
      if (attempt === 2) return jsonResponse(reconResponse('fba', 'warehouse', [
        reconRow('fba', 'warehouse', { warehouseId: '21', sku: 'SYN-FBA-1', observedQuantity: '8' }),
      ]))
      return hangingResponse()
    })
    const keys = ref<ReconciliationKey[]>([{ sourceAccount: 'SYN-A1', warehouseId: '21', sku: 'SYN-FBA-1' }])
    const scope = effectScope()
    try {
      const state = scope.run(() => useInventoryReconciliation('fba', () => 'warehouse', () => keys.value))!
      await flush()
      assert.equal(state.loading.value, false)
      assert.ok(state.error.value !== null && state.error.value.length > 0)
      assert.equal(state.find({ sourceAccount: 'SYN-A1', warehouseId: '21', sku: 'SYN-FBA-1' }), undefined)

      state.retry()
      await flush()
      assert.equal(state.error.value, null)
      assert.equal(state.find({ sourceAccount: 'SYN-A1', warehouseId: '21', sku: 'SYN-FBA-1' })?.observedQuantity, '8')

      // Trigger hanging fetch then dispose scope (unmount): loading clears and error stays null.
      keys.value = [{ sourceAccount: 'SYN-A1', warehouseId: '22', sku: 'SYN-FBA-2' }]
      await nextTick()
      assert.equal(state.loading.value, true)
      scope.stop()
      await flush()
      assert.equal(state.loading.value, false)
      assert.equal(state.error.value, null)
    } finally {
      scope.stop()
      net.restore()
    }
  })

  it('omits warehouseId on SKU evidence requests, parses 0051 stages / missingHeader / linkOnly, and rejects SKU shipment', async () => {
    const skuBody = {
      rows: [
        {
          kind: 'order',
          warehouseId: 'SYN-W1',
          documentCode: 'SYN-PO-1',
          lineId: '101',
          observedAt: '2030-01-01T00:00:00Z',
          detail: {
            missingHeader: true,
            orderedQuantity: '10',
            deliveredQuantity: '10',
            receivedQuantity: '10',
            undeliveredQuantity: '0',
            deliveredNotReceivedQuantity: '0',
            convertedQuantity: null,
            unconvertedQuantity: null,
            gaps: ['missingHeader'],
          },
        },
        {
          kind: 'order',
          warehouseId: null,
          documentCode: 'SYN-PO-2',
          lineId: '129:["SYN-PL-1","SYN-SKU-1"]',
          observedAt: '2030-01-01T00:00:00Z',
          detail: {
            missingHeader: false,
            orderedQuantity: null,
            deliveredQuantity: null,
            receivedQuantity: null,
            undeliveredQuantity: null,
            deliveredNotReceivedQuantity: null,
            linkOnly: true,
            gaps: ['unresolved129Link', 'missingWarehouse'],
          },
        },
      ],
      total: 2,
      page: 1,
      pageSize: 50,
      groupBy: 'sku',
      warehouseId: null,
      coverage: 'observedOnly',
      unmappedRows: 1,
      summary: null,
    }
    const net = stubFetch(() => jsonResponse(skuBody))
    try {
      const res = await fetchInventoryEvidence({
        sourceAccount: 'SYN-A1',
        warehouseId: null,
        groupBy: 'sku',
        sku: 'SYN-SKU-1',
        kind: 'order',
      })
      const url = new URL(net.calls[0]!.url, 'http://test.invalid')
      assert.equal(url.pathname, '/api/inventory/evidence')
      assert.equal(url.searchParams.get('groupBy'), 'sku')
      assert.equal(url.searchParams.has('warehouseId'), false)
      assert.equal(res.groupBy, 'sku')
      assert.equal(res.warehouseId, null)
      const [first, second] = res.rows as PurchaseEvidenceRow[]
      assert.equal(first!.warehouseId, 'SYN-W1')
      assert.equal(first!.detail.missingHeader, true)
      assert.equal(first!.detail.undeliveredQuantity, '0')
      assert.equal(first!.detail.deliveredNotReceivedQuantity, '0')
      assert.equal(first!.detail.convertedQuantity, null)
      assert.equal(hasStableOrderLineKey(first!), true)
      assert.equal(second!.warehouseId, null)
      assert.equal(second!.detail.linkOnly, true)
      assert.equal(second!.detail.undeliveredQuantity, null)
      assert.equal(hasStableOrderLineKey(second!), false)
      assert.throws(() => parseInventoryEvidenceResponse({ ...skuBody, warehouseId: 'SYN-W1' }, 'order', 'sku'))
      assert.throws(() => parseInventoryEvidenceResponse({ ...skuBody, rows: [], summary: { active: 0, pending: 0, closed: 0, unknown: 0, inTransit: null, overReceived: null, missingActiveQuantities: 0 } }, 'shipment', 'sku'))
    } finally {
      net.restore()
    }
  })
})
