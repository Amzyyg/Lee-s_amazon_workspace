import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { effectScope } from 'vue'
import ConsoleHome from '../src/views/agent/console/ConsoleHome.vue'
import ConsoleLeftRail from '../src/views/agent/console/ConsoleLeftRail.vue'
import DataSourcesPane from '../src/views/agent/console/DataSourcesPane.vue'
import InternalDataPane from '../src/views/agent/console/InternalDataPane.vue'
import McpSettings from '../src/views/agent/console/McpSettings.vue'
import {
  buildDefaultFormValues,
  buildOutboundParamPreview,
  computeQuerySignature,
  describeInternalDataError,
  describeZeroRowsNotice,
  formatCapabilityOptionLabel,
  formatCellValue,
  formatDisplayTime,
  formatEnumOptionLabel,
  normalizeFormParams,
  parseDiscoverResult,
  parseInternalDataOptions,
  parseQueryResult,
  shouldShowEmptyEnumOption,
  useInternalData,
  type InternalCapability,
  type InternalInputSpec,
} from '../src/views/agent/console/internalData'

const rawSources = import.meta.glob(
  [
    '../src/views/agent/console/ConsoleLeftRail.vue',
    '../src/views/agent/console/AgentConsoleView.vue',
    '../src/views/agent/console/ConsoleHome.vue',
    '../src/views/agent/console/InternalDataPane.vue',
    '../src/views/agent/console/McpSettings.vue',
    '../src/views/agent/console/DataSourcesPane.vue',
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

describe('Agent console UI structure for three left-rail sections & internal data pane', () => {
  it('left rail renders three sections, keeps existing entries, scrolls via rail-body, and omits redundant wording', () => {
    const rail = readSource('ConsoleLeftRail.vue')
    assert.match(rail, /class="rail-body"/)
    assert.match(rail, /<div class="rail-sec-hd">选品<\/div>/)
    assert.match(rail, /<div class="rail-sec-hd">运营<\/div>/)
    assert.match(rail, /<div class="rail-sec-hd">内部数据<\/div>/)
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

  it('internal data pane supports 3 modes, plain-language copy, server-only jijia config notice, wrappable revision, and no key/approval writes', () => {
    const pane = readSource('InternalDataPane.vue')
    assert.match(pane, /内部库/)
    assert.match(pane, /积加 MCP/)
    assert.match(pane, /组合查询/)
    assert.match(pane, /请由管理员在经营台服务端配置积加只读账号/)
    assert.match(pane, /本次填写的条件/)
    assert.match(pane, /积加还会使用管理员设置的固定条件，不会发送内部库结果/)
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
    assert.match(settings, /jijia 配置项/)
    assert.match(settings, /全 ERP 共 60 次\/分/)
    assert.match(settings, /同令牌权限相同/)

    const sources = readSource('DataSourcesPane.vue')
    assert.match(sources, /jijia 配置项/)
    assert.match(sources, /全 ERP 共 60 次\/分/)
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

    for (const comp of [ConsoleLeftRail, ConsoleHome, InternalDataPane, DataSourcesPane, McpSettings]) {
      assert.equal(typeof comp, 'object')
      assert.equal(typeof (comp as { render?: unknown; setup?: unknown }).setup, 'function')
    }
  })
})
