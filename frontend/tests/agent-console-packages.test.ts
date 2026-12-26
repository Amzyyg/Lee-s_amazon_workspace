import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { effectScope } from 'vue'
import {
  buildDefaultInputs,
  isTerminalPackageRunState,
  normalizeTypedInputs,
  parseManifestJsonText,
  type PackageInputField,
  type PackageManifest,
  type PackageRunState,
} from '../src/views/agent/console/packageTypes'
import {
  createPinnedDisableReview,
  createPinnedEnableReview,
  createPinnedRollbackReview,
  verifyPinnedDisable,
  verifyPinnedEnable,
  verifyPinnedRollback,
} from '../src/views/agent/console/PackageManagerPane.vue'
import {
  buildSavedRunInputItems,
  resolveDraftInputsForManifest,
  shouldSyncDraftInputs,
} from '../src/views/agent/console/PackageRunPane.vue'
import {
  parsePackageRun,
  parsePackagesSnapshot,
  parseRunsList,
  parseSourcesSnapshot,
  parseValidateResult,
  usePackageConsole,
} from '../src/views/agent/console/usePackageConsole'

const ORDER_TIME_MANIFEST: PackageManifest = {
  schemaVersion: 1,
  id: 'order-time',
  version: 1,
  title: '出单时间分布',
  description: '查看指定周数内按各站点当地时间统计的出单时段。',
  inputs: [{ id: 'weeks', label: '统计周数', type: 'enum', options: [4, 8, 12], default: 4 }],
  steps: [
    {
      id: 'distribution',
      title: '读取出单时间统计',
      dataset: { id: 'order_time', version: 1 },
      params: { periodMode: 'week', weeks: { input: 'weeks' } },
      fields: ['current.total.orders', 'current.byHour[].orders'],
    },
  ],
  blocks: [
    { type: 'metric', title: '总订单', stepId: 'distribution', fields: ['current.total.orders'], labels: ['订单数'] },
    { type: 'line', title: '当地各小时出单', stepId: 'distribution', fields: ['$index', 'current.byHour[].orders'], labels: ['当地小时', '订单数'] },
  ],
}

describe('packageTypes typed inputs and manifest parsing', () => {
  it('preserves numeric enum weeks, boolean false, integer zero, string bounds and valid calendar dates', () => {
    const fields: PackageInputField[] = [
      { id: 'weeks', label: '统计周数', type: 'enum', options: [4, 8, 12], default: 4 },
      { id: 'zeroOpt', label: '零选项', type: 'enum', options: [0, 7], default: 0 },
      { id: 'flag', label: '包含对比', type: 'boolean', default: false },
      { id: 'offset', label: '偏移量', type: 'integer', min: 0, max: 30, default: 0 },
      { id: 'account', label: '来源账号', type: 'string', min: 2, max: 10 },
      { id: 'startDate', label: '开始日期', type: 'date' },
    ]

    const defaults = buildDefaultInputs(fields)
    assert.deepEqual(defaults, {
      weeks: 4,
      zeroOpt: 0,
      flag: false,
      offset: 0,
      account: '',
      startDate: '',
    })

    const ok = normalizeTypedInputs(fields, {
      weeks: '8',
      zeroOpt: '0',
      flag: false,
      offset: '0',
      account: 'AZ01',
      startDate: '2026-02-28',
    })
    assert.equal(ok.ok, true)
    if (ok.ok) {
      assert.equal(ok.values.weeks, 8)
      assert.equal(typeof ok.values.weeks, 'number')
      assert.equal(ok.values.zeroOpt, 0)
      assert.equal(typeof ok.values.zeroOpt, 'number')
      assert.equal(ok.values.flag, false)
      assert.equal(typeof ok.values.flag, 'boolean')
      assert.equal(ok.values.offset, 0)
      assert.equal(typeof ok.values.offset, 'number')
      assert.equal(ok.values.account, 'AZ01')
      assert.equal(ok.values.startDate, '2026-02-28')
    }

    const bad = normalizeTypedInputs(fields, {
      weeks: 6,
      zeroOpt: '',
      flag: 'maybe',
      offset: '',
      account: 'A',
      startDate: '2026-02-30',
    })
    assert.equal(bad.ok, false)
    if (!bad.ok) {
      assert.ok(bad.errors.weeks)
      assert.ok(bad.errors.zeroOpt)
      assert.ok(bad.errors.flag)
      assert.ok(bad.errors.offset)
      assert.ok(bad.errors.account)
      assert.ok(bad.errors.startDate)
    }
  })

  it('rejects malformed manifest JSON cleanly without throwing and accepts valid manifests', () => {
    for (const raw of [
      '',
      '{bad json',
      '[]',
      JSON.stringify({ ...ORDER_TIME_MANIFEST, schemaVersion: 2 }),
      JSON.stringify({ ...ORDER_TIME_MANIFEST, version: 0 }),
      JSON.stringify({ ...ORDER_TIME_MANIFEST, id: '' }),
      JSON.stringify({ ...ORDER_TIME_MANIFEST, steps: 'not-array' }),
    ]) {
      const res = parseManifestJsonText(raw)
      assert.equal(res.ok, false)
    }
    const good = parseManifestJsonText(JSON.stringify(ORDER_TIME_MANIFEST))
    assert.equal(good.ok, true)
    if (good.ok) assert.equal(good.manifest.id, 'order-time')
  })
})

describe('usePackageConsole server shape parsers', () => {
  it('parses login/unavailable management, permission diffs, sources, runs and partial-week report blocks', () => {
    const snap = parsePackagesSnapshot({
      revision: 3,
      writable: true,
      management: 'login',
      packages: [
        {
          id: 'order-time',
          title: '出单时间分布',
          activeVersion: 1,
          versions: [
            {
              manifest: ORDER_TIME_MANIFEST,
              createdAt: '2026-12-25T10:00:00Z',
              trialRunId: 'trial-1',
              enabledBefore: true,
              permissions: ['order_time@1 ["current.total.orders"] {"periodMode":"week"}'],
              added: ['order_time@1 ["current.byHour[].orders"] {"periodMode":"week"}'],
              removed: [],
              delayed: ['order_time@1'],
            },
          ],
        },
      ],
      examples: [ORDER_TIME_MANIFEST],
    })
    assert.ok(snap)
    assert.equal(snap.management, 'login')
    assert.equal(snap.packages[0]?.versions[0]?.added.length, 1)
    assert.deepEqual(snap.packages[0]?.versions[0]?.delayed, ['order_time@1'])

    const unknownMgmt = parsePackagesSnapshot({
      revision: 0,
      writable: false,
      management: 'passcode',
      packages: [],
      examples: [],
    })
    assert.equal(unknownMgmt?.management, 'unavailable')
    assert.equal(parsePackagesSnapshot('bad'), null)
    assert.equal(parseValidateResult({}), null)

    const sources = parseSourcesSnapshot({
      sources: [
        {
          id: 'inventory_aging',
          version: 1,
          title: 'Inventory aging',
          description: 'Current snapshot',
          grain: 'summary',
          fields: [{ id: 'summary.sellingQuantity.value', meaning: 'Sellable', unit: 'by-row unit', summable: false }],
          inputSchema: { type: 'object' },
          notAdditive: 'Non-additive',
          gaps: ['Missing cost'],
          asOf: null,
          availability: 'unknown',
        },
      ],
    })
    assert.equal(sources?.sources[0]?.asOf, null)
    assert.equal(sources?.sources[0]?.availability, 'unknown')
  })

  it('parses all run history states, null cells, gaps and partialDays without zero coercion', () => {
    const states: PackageRunState[] = ['queued', 'running', 'done', 'partial', 'failed', 'stopped', 'interrupted']
    const list = parseRunsList({
      runs: states.map((state, idx) => ({
        id: `run-${idx}`,
        packageId: 'order-time',
        version: 1,
        mode: 'run',
        title: '出单时间分布',
        state,
        updatedAt: '2026-12-25T10:00:00Z',
      })),
    })
    assert.equal(list?.runs.length, states.length)
    assert.equal(isTerminalPackageRunState('queued'), false)
    assert.equal(isTerminalPackageRunState('running'), false)
    assert.equal(isTerminalPackageRunState('partial'), true)

    const run = parsePackageRun({
      id: 'run-p',
      packageId: 'order-time',
      version: 1,
      mode: 'run',
      title: '出单时间分布',
      state: 'partial',
      updatedAt: '2026-12-25T10:05:00Z',
      queuePosition: null,
      inputs: { weeks: 4 },
      steps: [
        {
          id: 'distribution',
          title: '读取出单时间统计',
          dataset: { id: 'order_time', version: 1 },
          state: 'done',
          condition: '{"periodMode":"week","weeks":4}',
          rule: '按登记口径读取',
          truncated: true,
          asOf: '2026-12-24',
          fetchedAt: '2026-12-25T10:05:00Z',
          error: null,
        },
      ],
      gaps: ['部分日期尚无发布记录。'],
      error: null,
      report: {
        title: '出单时间分布',
        blocks: [
          {
            type: 'bar',
            title: '按周订单',
            stepId: 'distribution',
            dataset: { id: 'order_time', version: 1 },
            asOf: '2026-12-24',
            fetchedAt: '2026-12-25T10:05:00Z',
            truncated: true,
            gaps: ['所选字段存在未知值。'],
            columns: ['周', '订单数'],
            rows: [['W1', 12], ['W2', null], ['W3', 5]],
            partialDays: [null, null, 3],
          },
        ],
        limits: ['不跨币种相加'],
      },
    })
    assert.ok(run)
    assert.equal(run.report?.blocks[0]?.rows[1]?.[1], null)
    assert.deepEqual(run.report?.blocks[0]?.partialDays, [null, null, 3])
    assert.equal(run.steps[0]?.truncated, true)
  })
})

describe('usePackageConsole authenticated client actions and stale guards', () => {
  it('refreshes revision on trial and 409 conflicts, omits passcodes, and drops stale openRun replies', async () => {
    const origFetch = globalThis.fetch
    const calls: Array<{ url: string; method: string; body: Record<string, unknown> | null; credentials?: RequestCredentials }> = []
    let serverRev = 1
    let trialId: string | null = null
    const runADeferred: { release: (() => void) | null } = { release: null }

    const snapJson = () =>
      Response.json({
        revision: serverRev,
        writable: true,
        management: 'login',
        packages: [
          {
            id: 'order-time',
            title: '出单时间分布',
            activeVersion: null,
            versions: [
              {
                manifest: ORDER_TIME_MANIFEST,
                createdAt: '2026-12-25T10:00:00Z',
                trialRunId: trialId,
                enabledBefore: false,
                permissions: ['order_time@1 ["current.total.orders"] {}'],
                added: ['order_time@1 ["current.total.orders"] {}'],
                removed: [],
                delayed: [],
              },
            ],
          },
        ],
        examples: [ORDER_TIME_MANIFEST],
      })

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const method = init?.method ?? 'GET'
      const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : null
      calls.push({ url, method, body, credentials: init?.credentials })

      if (url.endsWith('/api/agent/v2/packages') && method === 'GET') return snapJson()
      if (url.endsWith('/api/agent/v2/packages/order-time/trial')) {
        serverRev = 2
        trialId = 'trial-ok-1'
        return Response.json(
          {
            run: {
              id: trialId,
              packageId: 'order-time',
              version: 1,
              mode: 'trial',
              title: '出单时间分布',
              state: 'done',
              updatedAt: '2026-12-25T10:02:00Z',
              queuePosition: null,
              inputs: { weeks: 4 },
              steps: [],
              gaps: [],
              error: null,
              report: { title: '出单时间分布', blocks: [], limits: [] },
            },
          },
          { status: 202 },
        )
      }
      if (url.endsWith('/api/agent/v2/packages/order-time/enable')) {
        if (body?.revision !== serverRev) {
          return Response.json({ error: { code: 'packagesConflict', message: '功能包已更新，请刷新后重试。' } }, { status: 409 })
        }
        serverRev = 3
        return snapJson()
      }
      if (url.endsWith('/api/agent/v2/packages/runs/run-a')) {
        await new Promise<void>((resolve) => {
          runADeferred.release = resolve
        })
        return Response.json({
          run: {
            id: 'run-a', packageId: 'order-time', version: 1, mode: 'run', title: '旧记录 A',
            state: 'done', updatedAt: '2026-12-25T09:00:00Z', queuePosition: null,
            inputs: { weeks: 4 }, steps: [], gaps: [], error: null, report: null,
          },
        })
      }
      if (url.endsWith('/api/agent/v2/packages/runs/run-b')) {
        return Response.json({
          run: {
            id: 'run-b', packageId: 'order-time', version: 1, mode: 'run', title: '新记录 B',
            state: 'done', updatedAt: '2026-12-25T10:00:00Z', queuePosition: null,
            inputs: { weeks: 8 }, steps: [], gaps: [], error: null, report: null,
          },
        })
      }
      if (url.endsWith('/api/agent/v2/packages/sources')) {
        return Response.json({ error: { code: 'packagesUnavailable', message: '服务暂不可用' } }, { status: 503 })
      }
      return Response.json({ error: { code: 'notFound', message: '不存在' } }, { status: 404 })
    }) as typeof fetch

    const scope = effectScope()
    try {
      const client = scope.run(() => usePackageConsole())!
      await client.loadPackages()
      assert.equal(client.revision.value, 1)

      const trialRes = await client.startTrial('order-time', { revision: 1, version: 1, inputs: { weeks: 4 } })
      assert.equal(trialRes.ok, true)
      await new Promise((r) => setTimeout(r, 10))
      assert.equal(client.revision.value, 2)
      assert.equal(client.packages.value[0]?.versions[0]?.trialRunId, 'trial-ok-1')

      const staleEnable = await client.enableVersion('order-time', {
        revision: 1,
        version: 1,
        trialRunId: 'trial-ok-1',
        acceptAdded: true,
      })
      assert.equal(staleEnable.ok, false)
      if (!staleEnable.ok) assert.equal(staleEnable.status, 409)

      const okEnable = await client.enableVersion('order-time', {
        revision: 2,
        version: 1,
        trialRunId: 'trial-ok-1',
        acceptAdded: true,
      })
      assert.equal(okEnable.ok, true)
      assert.equal(client.revision.value, 3)

      const pA = client.openRun('run-a')
      const pB = client.openRun('run-b')
      await pB
      assert.equal(client.currentRun.value?.id, 'run-b')
      runADeferred.release?.()
      await pA
      assert.equal(client.currentRun.value?.id, 'run-b')

      const srcRes = await client.loadSources()
      assert.equal(srcRes, null)
      assert.equal(client.sourcesError.value, '服务暂不可用')

      for (const c of calls) {
        assert.equal(c.credentials, 'same-origin')
        if (c.body) assert.equal(Object.hasOwn(c.body, 'managementPasscode'), false)
      }
    } finally {
      scope.stop()
      globalThis.fetch = origFetch
    }
  })
})

describe('PackageRunPane saved-run vs next-run parameter sync regressions', () => {
  const mixedFields: PackageInputField[] = [
    { id: 'weeks', label: '统计周数', type: 'enum', options: [4, 8, 12], default: 4 },
    { id: 'includeZero', label: '包含零单', type: 'boolean', default: true },
    { id: 'minOrders', label: '最低订单', type: 'integer', min: 0, max: 100, default: 10 },
    { id: 'bucket', label: '档位', type: 'enum', options: [0, 7], default: 7 },
  ]

  it('hydrates weeks=8 on first display and reopening, keeping false and 0 without default overwrite', () => {
    const startedFromHome = resolveDraftInputsForManifest(
      ORDER_TIME_MANIFEST.inputs,
      { packageId: 'order-time', version: 1, inputs: { weeks: 8 } },
      'order-time',
      1,
    )
    assert.equal(startedFromHome.weeks, 8)
    assert.equal(typeof startedFromHome.weeks, 'number')

    const reopenedMixed = resolveDraftInputsForManifest(
      mixedFields,
      {
        packageId: 'order-time',
        version: 1,
        inputs: { weeks: 12, includeZero: false, minOrders: 0, bucket: 0 },
      },
      'order-time',
      1,
    )
    assert.equal(reopenedMixed.weeks, 12)
    assert.equal(reopenedMixed.includeZero, false)
    assert.equal(reopenedMixed.minOrders, 0)
    assert.equal(reopenedMixed.bucket, 0)
  })

  it('does not copy stale params across different versions or packages and skips sync on polling/index refresh', () => {
    const versionMismatch = resolveDraftInputsForManifest(
      ORDER_TIME_MANIFEST.inputs,
      { packageId: 'order-time', version: 1, inputs: { weeks: 8 } },
      'order-time',
      2,
    )
    assert.equal(versionMismatch.weeks, 4)

    const packageMismatch = resolveDraftInputsForManifest(
      ORDER_TIME_MANIFEST.inputs,
      { packageId: 'inventory-aging', version: 1, inputs: { weeks: 12 } },
      'order-time',
      1,
    )
    assert.equal(packageMismatch.weeks, 4)

    assert.equal(shouldSyncDraftInputs(null, { targetKey: 'order-time@1', runId: 'run-8' }), true)
    assert.equal(
      shouldSyncDraftInputs(
        { targetKey: 'order-time@1', runId: 'run-8' },
        { targetKey: 'order-time@1', runId: 'run-8' },
      ),
      false,
    )
    assert.equal(
      shouldSyncDraftInputs(
        { targetKey: 'order-time@1', runId: 'run-8' },
        { targetKey: 'order-time@1', runId: 'run-12' },
      ),
      true,
    )
    assert.equal(
      shouldSyncDraftInputs(
        { targetKey: 'order-time@1', runId: 'run-8' },
        { targetKey: 'order-time@2', runId: 'run-8' },
      ),
      true,
    )
  })

  it('builds immutable saved-run parameters with labels for active, upgraded, or disabled packages', () => {
    const withManifest = buildSavedRunInputItems(
      { inputs: { weeks: 8, includeZero: false, minOrders: 0 } },
      { inputs: mixedFields },
    )
    assert.deepEqual(withManifest, [
      { id: 'weeks', label: '统计周数', value: 8 },
      { id: 'includeZero', label: '包含零单', value: false },
      { id: 'minOrders', label: '最低订单', value: 0 },
    ])

    const disabledFallback = buildSavedRunInputItems({ inputs: { weeks: 8, region: 'all' } }, null)
    assert.deepEqual(disabledFallback, [
      { id: 'weeks', label: '统计周数', value: 8 },
      { id: 'region', label: '区域', value: 'all' },
    ])
  })
})

describe('PackageManagerPane pinned confirmation and stale-diff protection', () => {
  const grantV1 = 'order_time@1 ["current.total.orders"] {"periodMode":"week"}'
  const grantV2 = 'order_time@1 ["current.byHour[].orders","current.total.orders"] {"periodMode":"week"}'
  const manifestV2: PackageManifest = { ...ORDER_TIME_MANIFEST, version: 2 }

  it('rejects stale rollback approval after another device disables and refreshes with unseen added grants, then allows re-opened fresh diff', () => {
    const v1AtRev5 = {
      manifest: ORDER_TIME_MANIFEST,
      createdAt: '2026-12-25T10:00:00Z',
      trialRunId: 'trial-1',
      enabledBefore: true,
      permissions: [grantV1],
      added: [],
      removed: [grantV2],
      delayed: [],
    }
    const v2AtRev5 = {
      manifest: manifestV2,
      createdAt: '2026-12-25T11:00:00Z',
      trialRunId: 'trial-2',
      enabledBefore: true,
      permissions: [grantV1, grantV2],
      added: [],
      removed: [],
      delayed: [],
    }
    const snapRev5 = {
      revision: 5,
      packages: [{ id: 'order-time', title: '出单时间分布', activeVersion: 2, versions: [v2AtRev5, v1AtRev5] }],
    }

    // Normal safe rollback at revision 5 (no added permissions) succeeds with exact reviewed revision 5.
    const reviewRev5 = createPinnedRollbackReview('order-time', v1AtRev5, 5)
    const okNormal = verifyPinnedRollback(reviewRev5, snapRev5, false)
    assert.equal(okNormal.ok, true)
    if (okNormal.ok) assert.equal(okNormal.revision, 5)

    // Another device disables package -> revision 6; v1 now adds grantV1 relative to disabled state.
    const v1AtRev6 = { ...v1AtRev5, added: [grantV1], removed: [] }
    const snapRev6 = {
      revision: 6,
      packages: [{ id: 'order-time', title: '出单时间分布', activeVersion: null, versions: [v2AtRev5, v1AtRev6] }],
    }

    // Stale review MUST be rejected even before watcher fires or if checkbox was true.
    const rejectedUnchecked = verifyPinnedRollback(reviewRev5, snapRev6, false)
    assert.equal(rejectedUnchecked.ok, false)
    if (!rejectedUnchecked.ok) assert.equal(rejectedUnchecked.stale, true)

    const rejectedChecked = verifyPinnedRollback(reviewRev5, snapRev6, true)
    assert.equal(rejectedChecked.ok, false)
    if (!rejectedChecked.ok) assert.equal(rejectedChecked.stale, true)

    // Re-opening against fresh rev 6 requires explicit checkbox acceptance and submits exact revision 6.
    const freshReviewRev6 = createPinnedRollbackReview('order-time', v1AtRev6, 6)
    const needsConsent = verifyPinnedRollback(freshReviewRev6, snapRev6, false)
    assert.equal(needsConsent.ok, false)
    if (!needsConsent.ok) assert.equal(needsConsent.stale, false)

    const okFresh = verifyPinnedRollback(freshReviewRev6, snapRev6, true)
    assert.equal(okFresh.ok, true)
    if (okFresh.ok) assert.equal(okFresh.revision, 6)
  })

  it('pins enable and disable reviews to exact revision, trialRunId, activeVersion and grants', () => {
    const v1Draft = {
      manifest: ORDER_TIME_MANIFEST,
      createdAt: '2026-12-25T10:00:00Z',
      trialRunId: 'trial-a',
      enabledBefore: false,
      permissions: [grantV1],
      added: [grantV1],
      removed: [],
      delayed: [],
    }
    const snap3 = {
      revision: 3,
      packages: [{ id: 'order-time', title: '出单时间分布', activeVersion: null, versions: [v1Draft] }],
    }
    const enableRev = createPinnedEnableReview('order-time', v1Draft, 3)
    assert.ok(enableRev)
    const okEnable = verifyPinnedEnable(enableRev, snap3, true)
    assert.equal(okEnable.ok, true)
    if (okEnable.ok) assert.equal(okEnable.revision, 3)

    // Snapshot updates to rev 4 (e.g. another device changed active version / grants) -> stale even if accepted=true.
    const snap4 = {
      revision: 4,
      packages: [{ id: 'order-time', title: '出单时间分布', activeVersion: null, versions: [{ ...v1Draft, trialRunId: 'trial-b' }] }],
    }
    const staleEnable = verifyPinnedEnable(enableRev, snap4, true)
    assert.equal(staleEnable.ok, false)
    if (!staleEnable.ok) assert.equal(staleEnable.stale, true)

    const activePkg = { id: 'order-time', title: '出单时间分布', activeVersion: 1, versions: [v1Draft] }
    const disableRev = createPinnedDisableReview(activePkg, 7)
    assert.ok(disableRev)
    assert.equal(verifyPinnedDisable(disableRev, { revision: 7, packages: [activePkg] }).ok, true)
    const staleDisable = verifyPinnedDisable(disableRev, {
      revision: 8,
      packages: [{ ...activePkg, activeVersion: 2 }],
    })
    assert.equal(staleDisable.ok, false)
    if (!staleDisable.ok) assert.equal(staleDisable.stale, true)
  })
})
