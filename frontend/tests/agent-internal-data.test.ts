import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { effectScope } from 'vue'
import { onSessionExpired } from '../src/auth/authEvents'
import ConsoleHome from '../src/views/agent/console/ConsoleHome.vue'
import ConsoleLeftRail from '../src/views/agent/console/ConsoleLeftRail.vue'
import DataSourcesPane from '../src/views/agent/console/DataSourcesPane.vue'
import InternalDataPane from '../src/views/agent/console/InternalDataPane.vue'
import JijiaSettingsCard from '../src/views/agent/console/JijiaSettingsCard.vue'
import McpSettings from '../src/views/agent/console/McpSettings.vue'
import {
  buildDefaultFormValues,
  buildOutboundParamPreview,
  computeQuerySignature,
  describeInternalDataError,
  describeJijiaLastCheckStatus,
  describeJijiaSettingsError,
  describeJijiaSettingsState,
  describeJijiaToolStatus,
  describeZeroRowsNotice,
  formatCapabilityOptionLabel,
  formatCellValue,
  formatDisplayTime,
  formatEnumOptionLabel,
  normalizeFormParams,
  parseDiscoverResult,
  parseInternalDataOptions,
  parseJijiaSettings,
  parseQueryResult,
  shouldShowEmptyEnumOption,
  useInternalData,
  useJijiaSettings,
  type InternalCapability,
  type InternalInputSpec,
  type JijiaSettingsView,
  type JijiaToolStatus,
} from '../src/views/agent/console/internalData'

const rawSources = import.meta.glob(
  [
    '../src/views/agent/console/ConsoleLeftRail.vue',
    '../src/views/agent/console/AgentConsoleView.vue',
    '../src/views/agent/console/ConsoleHome.vue',
    '../src/views/agent/console/InternalDataPane.vue',
    '../src/views/agent/console/McpSettings.vue',
    '../src/views/agent/console/JijiaSettingsCard.vue',
    '../src/views/agent/console/DataSourcesPane.vue',
    '../src/views/agent/console/ConsoleArtifactPane.vue',
    '../src/views/agent/console/console.css',
  ],
  { query: '?raw', import: 'default', eager: true },
) as Record<string, string>

function readSource(name: string): string {
  const value = rawSources[`../src/views/agent/console/${name}`]
  assert.ok(value !== undefined, `missing source ${name}`)
  return value
}

const SAMPLE_INTERNAL_CAP: InternalCapability = {
  id: 'fba_current@1',
  label: 'FBA 当前库存',
  revision: 'rev-int-1',
  description: '读取当前 FBA 各状态库存快照',
  inputs: [
    { id: 'shop', label: '店铺', type: 'enum', required: true, options: ['all', 'AZ01'], default: 'all' },
    { id: 'days', label: '窗口天数', type: 'enum', required: true, options: [0, 7, 30], default: 7 },
    { id: 'skus', label: 'SKU 列表', type: 'string[]', required: false },
  ],
}

const SAMPLE_JIJIA_CAP: InternalCapability = {
  id: 'jijia.purchase.list',
  label: '采购单只读查询',
  revision: 'rev-jj-1',
  description: '查询积加自有采购单状态',
  inputs: [
    { id: 'skuList', label: 'SKU 列表', type: 'string[]', required: true },
    { id: 'warehouseIds', label: '仓库编号', type: 'integer[]', required: false },
    { id: 'startDate', label: '开始日期', type: 'date', required: false },
  ],
}

function makeJsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('internalData parsers & type-preserving form normalization', () => {
  it('parses /options, /discover and /query shapes without fabricating missing values', () => {
    const parsedOptions = parseInternalDataOptions({
      internal: [SAMPLE_INTERNAL_CAP],
      jijia: {
        state: 'ready',
        preview: true,
        capabilities: [SAMPLE_JIJIA_CAP],
        modules: [{ id: 'purchase', label: '采购模块' }],
      },
    })
    assert.ok(parsedOptions)
    assert.equal(parsedOptions.internal.length, 1)
    assert.equal(parsedOptions.internal[0]!.id, 'fba_current@1')
    assert.deepEqual(parsedOptions.internal[0]!.inputs[1]!.options, [0, 7, 30])
    assert.equal(typeof parsedOptions.internal[0]!.inputs[1]!.options![0], 'number')
    assert.equal(parsedOptions.jijia.state, 'ready')
    assert.equal(parsedOptions.jijia.preview, true)
    assert.deepEqual(parsedOptions.jijia.modules, [{ id: 'purchase', label: '采购模块' }])

    assert.equal(parseInternalDataOptions({ internal: [], jijia: { state: 'bogus' } }), null)

    const discovered = parseDiscoverResult({
      tools: [
        {
          name: 'jijia_po_read',
          description: '只读采购单',
          approved: false,
          revision: 'r2',
          inputs: [{ id: 'limit', label: '条数', type: 'integer', required: false, default: 20 }],
        },
      ],
      truncated: true,
    })
    assert.ok(discovered)
    assert.equal(discovered.truncated, true)
    assert.equal(discovered.tools[0]!.approved, false)
    assert.equal(discovered.tools[0]!.inputs?.[0]?.type, 'integer')

    const queryRes = parseQueryResult({
      source: 'internal',
      state: 'incomplete',
      scope: 'AZ01 · 全部站点',
      fetchedAt: '2026-12-26T12:20:00+08:00',
      asOf: null,
      columns: [
        { id: 'sku', label: 'SKU' },
        { id: 'qty', label: '可售' },
      ],
      rows: [{ sku: 'SKU-1', qty: 0 }, { sku: 'SKU-2', qty: null }],
      truncated: false,
      gaps: ['部分仓库尚未上报'],
    })
    assert.ok(queryRes)
    assert.equal(queryRes.asOf, null)
    assert.deepEqual(queryRes.gaps, ['部分仓库尚未上报'])
    assert.equal(queryRes.rows[0]!.qty, 0)
    assert.equal(queryRes.rows[1]!.qty, null)
  })

  it('normalizes all 8 input types, preserves enum/number/boolean types, and rejects invalid inputs', () => {
    const specs: InternalInputSpec[] = [
      { id: 'q', label: '关键词', type: 'string', required: true },
      { id: 'count', label: '数量', type: 'integer', required: true, default: 0 },
      { id: 'ratio', label: '阈值', type: 'number', required: false },
      { id: 'day', label: '日期', type: 'date', required: true },
      { id: 'flag', label: '包含在途', type: 'boolean', required: true, default: false },
      { id: 'optFlag', label: '可选开关', type: 'boolean', required: false },
      { id: 'weeks', label: '周数', type: 'enum', required: true, options: [0, 4, 8], default: 4 },
      { id: 'skus', label: 'SKU 列表', type: 'string[]', required: true },
      { id: 'whIds', label: '仓库ID', type: 'integer[]', required: true },
    ]

    const defaults = buildDefaultFormValues(specs)
    assert.equal(defaults.count, 0)
    assert.equal(defaults.flag, false)
    assert.equal(defaults.optFlag, '')
    assert.equal(defaults.weeks, 4)

    const ok = normalizeFormParams(specs, {
      q: '  SKU-001  ',
      count: '0',
      ratio: '12.5',
      day: '2026-02-28',
      flag: false,
      optFlag: '',
      weeks: '0',
      skus: 'A1，A2\nA3',
      whIds: '101, 0, -2',
    })
    assert.equal(ok.ok, true)
    if (ok.ok) {
      assert.equal(ok.params.q, 'SKU-001')
      assert.equal(ok.params.count, 0)
      assert.equal(typeof ok.params.count, 'number')
      assert.equal(ok.params.ratio, 12.5)
      assert.equal(ok.params.day, '2026-02-28')
      assert.equal(ok.params.flag, false)
      assert.equal(Object.hasOwn(ok.params, 'optFlag'), false)
      assert.equal(ok.params.weeks, 0)
      assert.equal(typeof ok.params.weeks, 'number')
      assert.deepEqual(ok.params.skus, ['A1', 'A2', 'A3'])
      assert.deepEqual(ok.params.whIds, [101, 0, -2])
    }

    const bad = normalizeFormParams(specs, {
      q: '   ',
      count: '1.5',
      ratio: 'abc',
      day: '2026-02-30',
      flag: '',
      weeks: 99,
      skus: ' , ',
      whIds: '10, bad',
    })
    assert.equal(bad.ok, false)
    if (!bad.ok) {
      assert.ok(bad.errors.q)
      assert.ok(bad.errors.count)
      assert.ok(bad.errors.ratio)
      assert.ok(bad.errors.day)
      assert.ok(bad.errors.flag)
      assert.ok(bad.errors.weeks)
      assert.ok(bad.errors.skus)
      assert.ok(bad.errors.whIds)
    }
  })

  it('formats empty cells as dash rather than 0 while preserving numeric 0 and booleans', () => {
    assert.deepEqual(formatCellValue(null), { text: '—', isEmpty: true, isNumeric: false })
    assert.deepEqual(formatCellValue(undefined), { text: '—', isEmpty: true, isNumeric: false })
    assert.deepEqual(formatCellValue(''), { text: '—', isEmpty: true, isNumeric: false })
    assert.deepEqual(formatCellValue('   '), { text: '—', isEmpty: true, isNumeric: false })
    assert.deepEqual(formatCellValue(0), { text: '0', isEmpty: false, isNumeric: true })
    assert.deepEqual(formatCellValue(false), { text: '否', isEmpty: false, isNumeric: false })
    assert.deepEqual(formatCellValue(true), { text: '是', isEmpty: false, isNumeric: false })
  })

  it('builds outbound Jijia preview strictly from filled Jijia inputs and formats enum labels cleanly', () => {
    const preview = buildOutboundParamPreview(
      [
        ...SAMPLE_JIJIA_CAP.inputs,
        { id: 'dim', label: '统计维度', type: 'enum', required: false, options: ['salesAnalysis', 'productAnalyzeMultiIndex', 'asin', 'sku'] },
      ],
      {
        skuList: 'SKU-1，SKU-2',
        warehouseIds: '',
        startDate: '2026-12-01',
        dim: 'salesAnalysis',
      },
    )
    assert.deepEqual(preview, [
      { id: 'skuList', label: 'SKU 列表', valueText: 'SKU-1、SKU-2' },
      { id: 'startDate', label: '开始日期', valueText: '2026-12-01' },
      { id: 'dim', label: '统计维度', valueText: 'ASIN 维度' },
    ])
  })

  it('formats enum labels, deduplicates optional default enum empty option, simplifies capability labels, and formats Beijing times', () => {
    assert.equal(formatEnumOptionLabel('salesAnalysis'), 'ASIN 维度')
    assert.equal(formatEnumOptionLabel('productAnalyzeMultiIndex'), '来源维度')
    assert.equal(formatEnumOptionLabel('asin'), 'ASIN')
    assert.equal(formatEnumOptionLabel('sku'), 'SKU')
    assert.equal(formatEnumOptionLabel('all'), '全部')

    assert.equal(
      shouldShowEmptyEnumOption({ id: 'shop', label: '店铺', type: 'enum', required: false, options: ['all', 'AZ01'], default: 'all' }),
      false,
    )
    assert.equal(
      shouldShowEmptyEnumOption({ id: 'shop', label: '店铺', type: 'enum', required: false, options: ['all', 'AZ01'] }),
      true,
    )
    assert.equal(
      shouldShowEmptyEnumOption({ id: 'shop', label: '店铺', type: 'enum', required: true, options: ['all', 'AZ01'] }),
      false,
    )

    const caps = [
      { id: 'sales@2', label: '商品销售' },
      { id: 'preview-aging', label: '库存库龄' },
    ]
    assert.equal(formatCapabilityOptionLabel(caps[0]!, caps), '商品销售')
    assert.equal(formatCapabilityOptionLabel(caps[1]!, caps), '库存库龄')
    const dupCaps = [
      { id: 'sales@1', label: '商品销售' },
      { id: 'sales@2', label: '商品销售' },
    ]
    assert.equal(formatCapabilityOptionLabel(dupCaps[1]!, dupCaps), '商品销售（sales@2）')

    assert.equal(formatDisplayTime('2026-12-26'), '2026-12-26')
    assert.equal(formatDisplayTime('2026-12-26T04:30:05Z'), '2026-12-26 12:30:05（北京时间）')
    assert.equal(formatDisplayTime('2026-12-26T12:30:05+08:00'), '2026-12-26 12:30:05（北京时间）')
    assert.equal(formatDisplayTime(null), '未知')
    assert.equal(formatDisplayTime(''), '未知')
  })

  it('distinguishes empty from incomplete/truncated zero-row results for both internal and jijia', () => {
    const intIncomplete = describeZeroRowsNotice({ source: 'internal', state: 'incomplete', truncated: false })
    assert.equal(intIncomplete.isWarning, true)
    assert.match(intIncomplete.text, /不能判定为无匹配记录/)
    assert.doesNotMatch(intIncomplete.text, /当前条件下内部库无匹配记录/)

    const jjTruncated = describeZeroRowsNotice({ source: 'jijia', state: 'incomplete', truncated: true })
    assert.equal(jjTruncated.isWarning, true)
    assert.match(jjTruncated.text, /不能判定为无匹配记录/)
    assert.doesNotMatch(jjTruncated.text, /当前条件下积加无匹配记录/)

    const intEmpty = describeZeroRowsNotice({ source: 'internal', state: 'empty', truncated: false })
    assert.equal(intEmpty.isWarning, false)
    assert.match(intEmpty.text, /当前条件下内部库无匹配记录/)

    const jjEmpty = describeZeroRowsNotice({ source: 'jijia', state: 'empty', truncated: false })
    assert.equal(jjEmpty.isWarning, false)
    assert.match(jjEmpty.text, /当前条件下积加无匹配记录/)
  })
})

describe('useInternalData composable workflow and isolation safeguards', () => {
  it('loads options without external calls, runs explicit discover, supports combo reuse and single-side failure isolation', async () => {
    const calls: Array<{ url: string; method: string; body: unknown }> = []
    let jijiaShouldFail = false

    const fakeFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const method = init?.method ?? 'GET'
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : null
      calls.push({ url, method, body })

      if (url.endsWith('/internal-data/options')) {
        return makeJsonResponse(200, {
          internal: [SAMPLE_INTERNAL_CAP],
          jijia: {
            state: 'ready',
            capabilities: [SAMPLE_JIJIA_CAP],
            modules: [{ id: 'purchase', label: '采购' }],
          },
        })
      }

      if (url.endsWith('/internal-data/discover')) {
        return makeJsonResponse(200, {
          tools: [{ name: 'jijia.purchase.list', description: '采购单', approved: true }],
          truncated: false,
        })
      }

      if (url.endsWith('/internal-data/query')) {
        const payload = body as { source: 'internal' | 'jijia'; capabilityId: string }
        if (payload.source === 'jijia' && jijiaShouldFail) {
          return makeJsonResponse(429, { error: { code: 'rateLimited', message: '积加每分钟调用超限' } })
        }
        return makeJsonResponse(200, {
          source: payload.source,
          state: 'ok',
          scope: payload.source === 'internal' ? 'AZ01' : '积加采购单',
          fetchedAt: '2026-12-26T12:25:00+08:00',
          asOf: payload.source === 'internal' ? '2026-12-26' : null,
          columns: [{ id: 'sku', label: 'SKU' }],
          rows: [{ sku: payload.source === 'internal' ? 'INT-SKU' : 'JJ-SKU' }],
          truncated: false,
          gaps: [],
        })
      }

      return makeJsonResponse(404, { error: { code: 'notFound', message: 'not found' } })
    }

    const scope = effectScope()
    const client = scope.run(() => useInternalData(fakeFetch))!

    // 1. Default options load performs only GET /options (no discover/query).
    await client.loadOptions()
    assert.equal(calls.length, 1)
    assert.equal(calls[0]!.method, 'GET')
    assert.ok(calls[0]!.url.endsWith('/internal-data/options'))

    // 2. Query internal DB alone.
    const intParams = { shop: 'AZ01', days: 7 }
    const intRes = await client.runSingleQuery('internal', {
      capability: SAMPLE_INTERNAL_CAP,
      params: intParams,
    })
    assert.ok(intRes)
    assert.equal(client.slots.internal.result?.rows[0]?.sku, 'INT-SKU')
    assert.equal(client.isSlotReusable('internal', SAMPLE_INTERNAL_CAP, intParams), true)
    assert.equal(client.isSlotReusable('internal', SAMPLE_INTERNAL_CAP, { shop: 'all', days: 7 }), false)

    // 3. Switch to combo and supplement Jijia only (reuseInternal: true) -> internal NOT re-fetched, single-side failure keeps internal!
    jijiaShouldFail = true
    const beforeSupplementCalls = calls.length
    const comboFail = await client.runComboQuery(
      { capability: SAMPLE_INTERNAL_CAP, params: intParams },
      { capability: SAMPLE_JIJIA_CAP, params: { skuList: ['SKU-1'] } },
      { reuseInternal: true },
    )
    assert.equal(calls.length, beforeSupplementCalls + 1, 'should only send jijia query when reusing internal')
    assert.equal((calls.at(-1)!.body as { source: string }).source, 'jijia')
    assert.equal(comboFail.jijia, null)
    assert.equal(client.slots.jijia.error, '积加每分钟调用超限')
    assert.equal(client.slots.internal.result?.rows[0]?.sku, 'INT-SKU', 'internal result stays preserved when jijia fails')
    assert.equal(client.slots.internal.reused, true)

    // 4. Retry Jijia supplement when Jijia succeeds -> both cards populated without re-querying internal.
    jijiaShouldFail = false
    const beforeRetryCalls = calls.length
    await client.runComboQuery(
      { capability: SAMPLE_INTERNAL_CAP, params: intParams },
      { capability: SAMPLE_JIJIA_CAP, params: { skuList: ['SKU-1'] } },
      { reuseInternal: true },
    )
    assert.equal(calls.length, beforeRetryCalls + 1)
    assert.equal(client.slots.jijia.result?.rows[0]?.sku, 'JJ-SKU')
    assert.equal(client.slots.internal.result?.rows[0]?.sku, 'INT-SKU')

    // 5. Invalidating internal clears old result and forces full dual fetch on next combo run.
    client.invalidateSource('internal')
    assert.equal(client.slots.internal.result, null)
    const beforeDualCalls = calls.length
    await client.runComboQuery(
      { capability: SAMPLE_INTERNAL_CAP, params: { shop: 'all', days: 30 } },
      { capability: SAMPLE_JIJIA_CAP, params: { skuList: ['SKU-2'] } },
      { reuseInternal: true },
    )
    assert.equal(calls.length, beforeDualCalls + 2, 'must query both sources after internal invalidation')

    // 6. Explicit discover only fires when invoked.
    const disc = await client.discoverTools('purchase')
    assert.ok(disc)
    assert.equal(disc.tools[0]!.name, 'jijia.purchase.list')
    assert.deepEqual(calls.at(-1)!.body, { module: 'purchase' })

    scope.stop()
  })

  it('produces stable query signatures and maps 401/403/409/429/502/503 errors cleanly', () => {
    const s1 = computeQuerySignature('internal', 'sales@2', 'r1', { b: 2, a: 1 })
    const s2 = computeQuerySignature('internal', 'sales@2', 'r1', { a: 1, b: 2 })
    const s3 = computeQuerySignature('internal', 'sales@2', 'r2', { a: 1, b: 2 })
    assert.equal(s1, s2)
    assert.notEqual(s1, s3)

    assert.match(describeInternalDataError(401, 'loginRequired', '', 'x'), /登录/)
    assert.match(describeInternalDataError(403, 'originRejected', '', 'x'), /同源/)
    assert.match(describeInternalDataError(409, 'conflict', '', 'x'), /刷新目录/)
    assert.match(describeInternalDataError(429, 'rateLimited', '', 'x'), /60 次\/分/)
    assert.match(describeInternalDataError(502, null, '', 'x'), /上游/)
    assert.match(describeInternalDataError(503, null, '', 'x'), /暂不可用/)
  })

  it('drops delayed in-flight version-A query results for both internal and jijia when options refresh changes revision or revokes capability', async () => {
    let optionsPhase: 'vA' | 'vB' | 'revoked' = 'vA'
    let releaseIntA!: () => void
    let releaseJjA!: () => void
    let intASignal: AbortSignal | undefined
    let jjASignal: AbortSignal | undefined

    const intCapA: InternalCapability = { ...SAMPLE_INTERNAL_CAP, revision: 'rev-int-A' }
    const intCapB: InternalCapability = { ...SAMPLE_INTERNAL_CAP, revision: 'rev-int-B' }
    const jjCapA: InternalCapability = { ...SAMPLE_JIJIA_CAP, revision: 'rev-jj-acct-A' }
    const jjCapB: InternalCapability = { ...SAMPLE_JIJIA_CAP, revision: 'rev-jj-acct-B' }

    const fakeFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : null

      if (url.endsWith('/internal-data/options')) {
        if (optionsPhase === 'vA') {
          return makeJsonResponse(200, {
            internal: [intCapA],
            jijia: { state: 'ready', capabilities: [jjCapA], modules: [] },
          })
        }
        if (optionsPhase === 'vB') {
          return makeJsonResponse(200, {
            internal: [intCapB],
            jijia: { state: 'ready', capabilities: [jjCapB], modules: [] },
          })
        }
        return makeJsonResponse(200, {
          internal: [],
          jijia: { state: 'pendingApproval', capabilities: [], modules: [] },
        })
      }

      if (url.endsWith('/internal-data/query')) {
        const payload = body as { source: 'internal' | 'jijia'; revision: string }
        if (payload.source === 'internal' && payload.revision === 'rev-int-A') {
          intASignal = init?.signal ?? undefined
          await new Promise<void>((resolve) => {
            releaseIntA = resolve
          })
          // Intentionally resolve even after abort to verify sequence + revision drop!
          return makeJsonResponse(200, {
            source: 'internal',
            state: 'ok',
            scope: '旧版本 A 范围',
            fetchedAt: '2026-12-26T04:30:00Z',
            asOf: '2026-12-26',
            columns: [{ id: 'sku', label: 'SKU' }],
            rows: [{ sku: 'OLD-INT-A' }],
            truncated: false,
            gaps: [],
          })
        }
        if (payload.source === 'jijia' && payload.revision === 'rev-jj-acct-A') {
          jjASignal = init?.signal ?? undefined
          await new Promise<void>((resolve) => {
            releaseJjA = resolve
          })
          return makeJsonResponse(200, {
            source: 'jijia',
            state: 'ok',
            scope: '旧账号 A 范围',
            fetchedAt: '2026-12-26T04:30:00Z',
            asOf: null,
            columns: [{ id: 'sku', label: 'SKU' }],
            rows: [{ sku: 'OLD-JJ-A' }],
            truncated: false,
            gaps: [],
          })
        }
        return makeJsonResponse(200, {
          source: payload.source,
          state: 'ok',
          scope: '新版本 B 范围',
          fetchedAt: '2026-12-26T04:35:00Z',
          asOf: '2026-12-26',
          columns: [{ id: 'sku', label: 'SKU' }],
          rows: [{ sku: payload.source === 'internal' ? 'NEW-INT-B' : 'NEW-JJ-B' }],
          truncated: false,
          gaps: [],
        })
      }

      return makeJsonResponse(404, { error: { code: 'notFound', message: 'not found' } })
    }

    const scope = effectScope()
    const client = scope.run(() => useInternalData(fakeFetch))!

    await client.loadOptions()
    // Start in-flight queries for version A on BOTH sources.
    const pendingIntA = client.runSingleQuery('internal', { capability: intCapA, params: { shop: 'all', days: 7 } })
    const pendingJjA = client.runSingleQuery('jijia', { capability: jjCapA, params: { skuList: ['S1'] } })
    assert.equal(client.slots.internal.loading, true)
    assert.equal(client.slots.jijia.loading, true)
    assert.equal(client.slots.internal.capabilityRevision, 'rev-int-A')
    assert.equal(client.slots.jijia.capabilityRevision, 'rev-jj-acct-A')

    // Refresh options to same IDs with new revisions (vB, e.g., changed fixed account).
    optionsPhase = 'vB'
    await client.loadOptions()
    assert.equal(intASignal?.aborted, true, 'in-flight internal vA must be aborted on revision change')
    assert.equal(jjASignal?.aborted, true, 'in-flight jijia vA must be aborted on revision change')
    assert.equal(client.slots.internal.loading, false)
    assert.equal(client.slots.jijia.loading, false)
    assert.equal(client.slots.internal.result, null)
    assert.equal(client.slots.jijia.result, null)

    // Release delayed vA responses -> both must be discarded completely.
    releaseIntA()
    releaseJjA()
    assert.equal(await pendingIntA, null)
    assert.equal(await pendingJjA, null)
    assert.equal(client.slots.internal.result, null)
    assert.equal(client.slots.jijia.result, null)

    // Query vB successfully, then refresh options with permissions revoked -> displayed results must clear!
    await client.runSingleQuery('internal', { capability: intCapB, params: { shop: 'all', days: 7 } })
    await client.runSingleQuery('jijia', { capability: jjCapB, params: { skuList: ['S1'] } })
    assert.equal(client.slots.internal.result?.rows[0]?.sku, 'NEW-INT-B')
    assert.equal(client.slots.jijia.result?.rows[0]?.sku, 'NEW-JJ-B')

    optionsPhase = 'revoked'
    await client.loadOptions()
    assert.equal(client.slots.internal.result, null)
    assert.equal(client.slots.jijia.result, null)

    scope.stop()
  })
})

describe('Agent console UI structure for space-based left rail & internal data pane', () => {
  it('left rail renders space switcher, space-scoped shortcuts, scrolls via rail-body, and omits redundant wording', () => {
    const rail = readSource('ConsoleLeftRail.vue')
    assert.match(rail, /class="rail-body"/)
    assert.match(rail, /岗位空间/)
    assert.match(rail, /运营专项直达/)
    assert.match(rail, /选品专项直达/)
    assert.match(rail, /内部数据查询/)
    assert.match(rail, /新建分析/)
    assert.match(rail, /搜索历史记录/)
    assert.match(rail, /功能包/)
    assert.match(rail, /数据来源/)
    assert.match(rail, /设置/)
    assert.doesNotMatch(rail, /专用/)

    const home = readSource('ConsoleHome.vue')
    assert.match(home, /内部数据查询/)
    assert.doesNotMatch(home, /专用/)
  })

  it('internal data pane supports 3 modes, plain-language copy, direct entry to jijia settings, wrappable revision, and no stale server-only copy', () => {
    const pane = readSource('InternalDataPane.vue')
    assert.match(pane, /内部库/)
    assert.match(pane, /积加 MCP/)
    assert.match(pane, /组合查询/)
    assert.match(pane, /前往配置积加账号/)
    assert.match(pane, /前往配置并检查/)
    assert.match(pane, /handleGoJijiaSettings/)
    assert.match(pane, /本次填写的条件/)
    assert.match(pane, /使用积加账号已授权的全部店铺，只开放列出的只读工具，内部库数据不会发给积加/)
    assert.match(pane, /查看该模块工具/)
    assert.match(pane, /只补查积加/)
    assert.match(pane, /一起查询/)
    assert.match(pane, /使用默认/)
    assert.match(pane, /模拟数据/)
    assert.match(pane, /id-tool-rev/)
    assert.match(pane, /overflow-wrap: anywhere/)
    assert.match(pane, /describeZeroRowsNotice/)
    assert.match(pane, /selectedInternalRevision/)
    assert.match(pane, /selectedJijiaRevision/)
    assert.doesNotMatch(pane, /当前条件下内部库无匹配记录|当前条件下积加侧无匹配记录/)
    assert.doesNotMatch(pane, /只向积加发送下方条件|显式|并发|分源|手填|两条独立只读请求|系统凭据/)
    assert.doesNotMatch(pane, /RunConfigPicker/)
    assert.doesNotMatch(pane, /type="password"/)

    const settings = readSource('McpSettings.vue')
    assert.match(settings, /JijiaSettingsCard/)

    const jijiaCard = readSource('JijiaSettingsCard.vue')
    assert.match(jijiaCard, /X-App-Id/)
    assert.match(jijiaCard, /X-App-Key/)
    assert.match(jijiaCard, /type="password"/)
    assert.match(jijiaCard, /autocomplete="new-password"/)
    assert.match(jijiaCard, /保存并连接/)
    assert.match(jijiaCard, /已填写，不回显/)
    assert.match(jijiaCard, /重新检查/)
    assert.match(jijiaCard, /更换账号/)
    assert.match(jijiaCard, /确认清除/)
    assert.match(jijiaCard, /user-select: text/)
    assert.match(jijiaCard, /使用积加账号已授权的全部店铺，只开放列出的只读工具/)
    assert.match(jijiaCard, /内部库数据不会发给积加/)
    assert.match(jijiaCard, /全 ERP 共 60 次\/分/)
    assert.doesNotMatch(jijiaCard, /localStorage|sessionStorage|console\.log/)

    const sources = readSource('DataSourcesPane.vue')
    assert.match(sources, /使用积加账号已授权的全部店铺，只开放列出的只读工具，内部库数据不会发给积加/)
    assert.match(sources, /全 ERP 共 60 次\/分/)

    // Old server-only wording must not remain in any updated file.
    const stalePattern =
      /由管理员在经营台服务端|由服务端配置|页面不支持直接输入密钥或批准工具|页面不支持输入密钥或批准工具|本页不能直接开通或填写密钥|待服务端开通|等待服务端开通|待服务端核准工具|jijia 配置项|本页不填写密钥/
    for (const file of ['McpSettings.vue', 'JijiaSettingsCard.vue', 'InternalDataPane.vue', 'DataSourcesPane.vue']) {
      assert.doesNotMatch(readSource(file), stalePattern, `stale copy remained in ${file}`)
    }

    // Wide Jijia result table keeps horizontal scroll + sticky first column.
    const artifact = readSource('ConsoleArtifactPane.vue')
    const css = readSource('console.css')
    assert.match(artifact, /ac-wide-table-wrap/)
    assert.match(artifact, /ac-wide-table/)
    assert.match(css, /\.ac-wide-table-wrap\s*\{[^}]*overflow-x:\s*auto/)
    assert.match(css, /\.ac-wide-table\s+th:first-child,\s*\.agent-console\s+\.ac-wide-table\s+td:first-child\s*\{[^}]*position:\s*sticky;\s*left:\s*0/)
  })

  it('AgentConsoleView integrates InternalDataPane, moves focus out of collapsed narrow rail, and modified SFCs compile', () => {
    const consoleView = readSource('AgentConsoleView.vue')
    assert.match(consoleView, /InternalDataPane/)
    assert.match(consoleView, /useInternalData/)
    assert.match(consoleView, /moveFocusOutOfRail/)
    assert.match(consoleView, /collapseLeftRailIfNarrow/)
    assert.doesNotMatch(consoleView, /PageFrame|AppShell/)

    const rail = readSource('ConsoleLeftRail.vue')
    assert.match(rail, /active\.blur\(\)/)

    for (const comp of [ConsoleLeftRail, ConsoleHome, InternalDataPane, DataSourcesPane, McpSettings, JijiaSettingsCard]) {
      assert.equal(typeof comp, 'object')
      assert.equal(typeof (comp as { render?: unknown; setup?: unknown }).setup, 'function')
    }
  })
})

describe('Jijia settings parser, status/error mapping, and useJijiaSettings workflow', () => {
  const SAMPLE_UNCONFIGURED: JijiaSettingsView = {
    revision: 1,
    writable: true,
    hasCredentials: false,
    source: 'none',
    state: 'unconfigured',
    lastCheck: null,
    tools: [
      { id: 'get_sales_summary', label: '销售汇总', status: 'unchecked', module: 'sales', detail: null },
      { id: 'get_fba_stock', label: 'FBA 库存', status: 'unchecked', module: 'inventory', detail: null },
      { id: 'get_po_list', label: '采购单列表', status: 'unchecked', module: 'purchase', detail: null },
    ],
  }

  const SAMPLE_READY: JijiaSettingsView = {
    revision: 2,
    writable: true,
    hasCredentials: true,
    source: 'page',
    state: 'ready',
    lastCheck: {
      at: '2026-12-29T10:15:00Z',
      status: 'ok',
      code: null,
      message: null,
    },
    tools: [
      { id: 'get_sales_summary', label: '销售汇总', status: 'enabled', module: 'sales', detail: null },
      { id: 'get_fba_stock', label: 'FBA 库存', status: 'enabled', module: 'inventory', detail: null },
      { id: 'get_po_list', label: '采购单列表', status: 'enabled', module: 'purchase', detail: null },
    ],
  }

  it('strictly parses valid JijiaSettingsView and rejects malformed views', () => {
    const parsed = parseJijiaSettings(SAMPLE_READY)
    assert.deepEqual(parsed, SAMPLE_READY)

    assert.equal(parseJijiaSettings(null), null)
    assert.equal(parseJijiaSettings('bad'), null)
    assert.equal(parseJijiaSettings({ ...SAMPLE_READY, revision: -1 }), null)
    assert.equal(parseJijiaSettings({ ...SAMPLE_READY, revision: 1.5 }), null)
    assert.equal(parseJijiaSettings({ ...SAMPLE_READY, writable: 'yes' }), null)
    assert.equal(parseJijiaSettings({ ...SAMPLE_READY, hasCredentials: 1 }), null)
    assert.equal(parseJijiaSettings({ ...SAMPLE_READY, source: 'env' }), null)
    assert.equal(parseJijiaSettings({ ...SAMPLE_READY, state: 'broken' }), null)
    assert.equal(parseJijiaSettings({ ...SAMPLE_READY, lastCheck: { at: '', status: 'ok', code: null, message: null } }), null)
    assert.equal(parseJijiaSettings({ ...SAMPLE_READY, lastCheck: { at: '2026-12-29T10:00:00Z', status: 'unknown', code: null, message: null } }), null)
    assert.equal(parseJijiaSettings({ ...SAMPLE_READY, tools: 'not-array' }), null)
    assert.equal(
      parseJijiaSettings({
        ...SAMPLE_READY,
        tools: [{ id: 't1', label: 'T1', status: 'bogus', module: null, detail: null }],
      }),
      null,
    )
    assert.equal(
      parseJijiaSettings({
        ...SAMPLE_READY,
        tools: [{ id: '', label: 'T1', status: 'enabled', module: null, detail: null }],
      }),
      null,
    )
  })

  it('maps all tool statuses, settings states, lastCheck statuses, and HTTP error codes while preserving server messages', () => {
    const allStatuses: JijiaToolStatus[] = [
      'enabled',
      'unchecked',
      'notFound',
      'schemaMismatch',
      'notReadOnly',
      'changed',
      'error',
    ]
    for (const st of allStatuses) {
      const meta = describeJijiaToolStatus(st)
      assert.ok(meta.label.length > 0)
    }
    assert.equal(describeJijiaToolStatus('enabled').label, '已启用')
    assert.equal(describeJijiaToolStatus('unchecked').label, '未检查')
    assert.equal(describeJijiaToolStatus('notFound').label, '未找到工具')
    assert.equal(describeJijiaToolStatus('schemaMismatch').label, '参数结构不匹配')
    assert.equal(describeJijiaToolStatus('notReadOnly').label, '非只读已拦截')
    assert.equal(describeJijiaToolStatus('changed').label, '工具定义已变更')
    assert.equal(describeJijiaToolStatus('error').label, '检查失败')

    assert.equal(describeJijiaSettingsState('ready').label, '已就绪')
    assert.equal(describeJijiaSettingsState('pendingApproval').label, '待检查开通')
    assert.equal(describeJijiaSettingsState('unconfigured').label, '未配置')
    assert.equal(describeJijiaSettingsState('unavailable').label, '暂不可用')

    assert.equal(describeJijiaLastCheckStatus('ok').label, '检查通过')
    assert.equal(describeJijiaLastCheckStatus('partial').label, '部分工具可用')
    assert.equal(describeJijiaLastCheckStatus('failed').label, '检查失败')

    assert.match(describeJijiaSettingsError(401, 'loginRequired', '', 'fb'), /登录/)
    assert.match(describeJijiaSettingsError(403, 'originRejected', '', 'fb'), /同源/)
    assert.equal(describeJijiaSettingsError(400, 'invalidRequest', '缺少 AppKey', 'fb'), '缺少 AppKey')
    assert.equal(describeJijiaSettingsError(409, 'settingsConflict', '版本冲突请刷新', 'fb'), '版本冲突请刷新')
    assert.equal(describeJijiaSettingsError(422, 'invalidCredentials', '积加鉴权失败', 'fb'), '积加鉴权失败')
    assert.equal(describeJijiaSettingsError(429, 'rateLimited', '积加限流中', 'fb'), '积加限流中')
    assert.match(describeJijiaSettingsError(429, 'turnLimit', '', 'fb'), /正在执行/)
    assert.match(describeJijiaSettingsError(503, 'authUnavailable', '', 'fb'), /登录校验/)
    assert.match(describeJijiaSettingsError(503, 'settingsUnavailable', '', 'fb'), /持久化/)
  })

  it('clears credentials immediately after save, prevents duplicate submit, refreshes internal-data options, and reports 401', async () => {
    let releaseSave!: () => void
    let optionsReloadCount = 0
    const postBodies: unknown[] = []
    let unauthorizedEvents = 0
    const offUnauthorized = onSessionExpired(() => {
      unauthorizedEvents += 1
    })

    const fakeFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const method = init?.method ?? 'GET'
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : null

      if (url.endsWith('/internal-data/options')) {
        optionsReloadCount += 1
        return makeJsonResponse(200, {
          internal: [SAMPLE_INTERNAL_CAP],
          jijia: { state: 'ready', capabilities: [SAMPLE_JIJIA_CAP], modules: [] },
        })
      }

      if (url.endsWith('/jijia/settings') && method === 'GET') {
        return makeJsonResponse(200, SAMPLE_UNCONFIGURED)
      }

      if (url.endsWith('/jijia/settings') && method === 'POST') {
        postBodies.push(body)
        if ((body as { op?: string })?.op === 'save') {
          await new Promise<void>((resolve) => {
            releaseSave = resolve
          })
          return makeJsonResponse(200, SAMPLE_READY)
        }
        if ((body as { op?: string })?.op === 'check') {
          return makeJsonResponse(401, { error: { code: 'loginRequired', message: '请重新登录' } })
        }
      }

      return makeJsonResponse(404, { error: { code: 'notFound', message: 'not found' } })
    }

    const scope = effectScope()
    const internalClient = scope.run(() => useInternalData(fakeFetch))!
    const jijia = scope.run(() => useJijiaSettings(fakeFetch))!

    try {
      await jijia.loadSettings()
      assert.equal(jijia.settings.value?.state, 'unconfigured')

      jijia.appId.value = 'app-id-123'
      jijia.appKey.value = 'secret-key-456'

      // Start save and attempt duplicate submit while in-flight.
      const pendingSave = jijia.saveCredentials()
      assert.equal(jijia.saving.value, true)
      assert.equal(jijia.busy.value, true)
      const dup = await jijia.saveCredentials()
      assert.equal(dup, null)
      assert.equal(postBodies.length, 1)

      releaseSave()
      const saved = await pendingSave
      assert.ok(saved)
      assert.equal(saved.state, 'ready')
      // Credentials must be cleared immediately after save succeeds.
      assert.equal(jijia.appId.value, '')
      assert.equal(jijia.appKey.value, '')
      assert.equal(jijia.editingCredentials.value, false)

      // Allow background reloadActiveInternalDataOptions() fetch + json parsing to settle.
      await new Promise((resolve) => setTimeout(resolve, 0))
      assert.equal(optionsReloadCount, 1)
      assert.equal(internalClient.options.value?.jijia.state, 'ready')

      // 401 on recheck triggers reportUnauthorized.
      const checked = await jijia.recheck()
      assert.equal(checked, null)
      assert.equal(jijia.errorCode.value, 'loginRequired')
      assert.equal(unauthorizedEvents, 1)
    } finally {
      offUnauthorized()
      scope.stop()
    }
  })

  it('preserves typed credentials across 409 settingsConflict and refreshAfterConflict, and enforces 2-step clear confirmation', async () => {
    let serverRevision = 2
    const postOps: Array<{ op: string; revision: number }> = []

    const fakeFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const method = init?.method ?? 'GET'
      const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as { op: string; revision: number }) : null

      if (url.endsWith('/jijia/settings') && method === 'GET') {
        return makeJsonResponse(200, {
          ...SAMPLE_READY,
          revision: serverRevision,
        })
      }

      if (url.endsWith('/jijia/settings') && method === 'POST' && body) {
        postOps.push({ op: body.op, revision: body.revision })
        if (body.op === 'save' && body.revision < serverRevision) {
          return makeJsonResponse(409, {
            error: { code: 'settingsConflict', message: '配置已变更，请刷新后重试' },
          })
        }
        if (body.op === 'clear') {
          serverRevision += 1
          return makeJsonResponse(200, {
            ...SAMPLE_UNCONFIGURED,
            revision: serverRevision,
          })
        }
      }

      return makeJsonResponse(404, { error: { code: 'notFound', message: 'not found' } })
    }

    const scope = effectScope()
    const jijia = scope.run(() => useJijiaSettings(fakeFetch))!

    await jijia.loadSettings()
    assert.equal(jijia.settings.value?.revision, 2)

    // User opens "更换账号" and types new credentials while server advances to revision 3.
    jijia.startReplaceCredentials()
    jijia.appId.value = 'new-app-id'
    jijia.appKey.value = 'new-app-key'
    serverRevision = 3

    const failedSave = await jijia.saveCredentials()
    assert.equal(failedSave, null)
    assert.equal(jijia.conflict.value, true)
    assert.equal(jijia.error.value, '配置已变更，请刷新后重试')
    assert.equal(jijia.appId.value, 'new-app-id', '409 must keep typed appId')
    assert.equal(jijia.appKey.value, 'new-app-key', '409 must keep typed appKey')
    assert.equal(jijia.editingCredentials.value, true)

    // Refreshing after conflict updates revision without wiping typed credentials.
    const refreshed = await jijia.refreshAfterConflict()
    assert.equal(refreshed?.revision, 3)
    assert.equal(jijia.conflict.value, false)
    assert.equal(jijia.error.value, '')
    assert.equal(jijia.appId.value, 'new-app-id', 'refresh after 409 must keep typed appId')
    assert.equal(jijia.appKey.value, 'new-app-key', 'refresh after 409 must keep typed appKey')

    // Clear requires explicit two-step confirmation.
    jijia.cancelReplaceCredentials()
    const prematureClear = await jijia.confirmClear()
    assert.equal(prematureClear, null)
    assert.equal(postOps.filter((p) => p.op === 'clear').length, 0)

    jijia.requestClear()
    assert.equal(jijia.confirmingClear.value, true)
    jijia.cancelClear()
    assert.equal(jijia.confirmingClear.value, false)
    assert.equal(postOps.filter((p) => p.op === 'clear').length, 0)

    jijia.requestClear()
    const cleared = await jijia.confirmClear()
    assert.ok(cleared)
    assert.equal(cleared.hasCredentials, false)
    assert.equal(cleared.state, 'unconfigured')
    assert.equal(jijia.confirmingClear.value, false)
    assert.deepEqual(postOps.at(-1), { op: 'clear', revision: 3 })

    scope.stop()
  })
})
