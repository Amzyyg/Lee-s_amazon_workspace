// Products overview & product management migration (Batch 4): bounded offline tests with synthetic values only.
// Covers production response parsers, exact >2^53 string formatting, numeric-ID operator retention,
// opaque filter query serialization, HTTP 400/404/503/401 error semantics, direct-listings lazy loading,
// route-leave request guard, tab focus/ARIA wiring, InspectorDrawer wiring, and detail abort/identity isolation.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { afterEach, describe, it } from 'node:test'
import { createRenderer, defineComponent, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { ApiError, LOGIN_REQUIRED } from '../src/api/http'
import {
  buildProductListingsQuery,
  fetchProductDetail,
  fetchProductFilters,
  fetchProductListings,
  fetchProductOverview,
  parseProductDetailResponse,
  parseProductFiltersResponse,
  parseProductListingsResponse,
  parseProductOverviewResponse,
  toProductFailure,
} from '../src/api/products'
import { groupItems } from '../src/components/shell/navGroups'
import { NAVIGATION } from '../src/config/navigation'
import { t } from '../src/i18n'
import { enProducts } from '../src/i18n/en.products'
import { zhCNProducts } from '../src/i18n/zh-CN.products'
import ProductsView from '../src/views/products/ProductsView.vue'
import {
  formatInchesAsCm,
  formatLocalMoney,
  formatOriginalImperial,
  formatPoundsAsKg,
  formatRawMetric,
  formatRawMoneyTitle,
  formatSharePercent,
  parseProductsTabParam,
  resolveProductsTabLoadNeeds,
} from '../src/views/products/productsFormat'
import { jsonResponse, sleep, stubFetch } from './helpers'

const ID_ROW_A = 'eyJhY2NvdW50IjoiU1lOLTAxIiwibWFya2V0IjoiVUsiLCJsaXN0aW5nSWQiOiJMLTEwMSJ9'
const ID_ROW_B = 'eyJhY2NvdW50IjoiU1lOLTEyIiwibWFya2V0IjoiREUiLCJsaXN0aW5nSWQiOiJMLTIwMiJ9'
const TOK_SHOP_01 = 'acct:SYN01|shop:SYN-SHOP-01'
const TOK_CAT_HOSE = 'cat1:SYN-HOSE'
const TOK_CAT_HOSE_NOZZLE = 'cat2:SYN-HOSE-NOZZLE'
const TOK_CAT_TOOLS = 'cat1:SYN-TOOLS'
const TOK_CAT_TOOLS_DRILL = 'cat2:SYN-TOOLS-DRILL'
const LARGE_INT = '9007199254740993'
const LARGE_DEC = '9007199254740993.01'

const makeOverviewPayload = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  status: 'ready',
  publishedAt: '2026-12-02T16:00:00Z',
  warnings: [],
  statusMappingAvailable: true,
  asinTotal: LARGE_INT,
  listingTotal: '340',
  onSaleListingTotal: '290',
  offSaleListingTotal: '45',
  fbaSellableTotal: '4820',
  fbaPublishedAt: '2026-12-02T15:30:00Z',
  fbaSource: 'mart.fba_inventory_current.available',
  sales30dTotal: '9150',
  salesRange: {
    startDate: '2026-11-03',
    endDate: '2026-12-02',
    missingDates: ['2026-11-18'],
  },
  totalSkuCount: '96',
  categoriesBySku: [
    { key: TOK_CAT_HOSE, label: 'Syn Hose', skuCount: '60', shareRatio: '0.625' },
    { key: 'unclassified', label: '未分类', skuCount: '36', shareRatio: '0.375' },
  ],
  operatorsOnSale: [
    { key: 'SYN01:op_a', operatorName: 'Syn Operator A', onSaleCount: '180' },
    { key: 'SYN01:99881', operatorName: '99881', onSaleCount: '12' },
    { key: 'SYN12:op_b', operatorName: 'Syn Operator B', onSaleCount: '0' },
  ],
  sitesOnSale: [
    { key: 'UK', siteLabel: '英国站', onSaleCount: '150' },
    { key: 'DE', siteLabel: '德国站', onSaleCount: '140' },
  ],
  ...overrides,
})

const makeFiltersPayload = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  status: 'ready',
  publishedAt: '2026-12-02T16:00:00Z',
  warnings: [],
  statusMappingAvailable: true,
  sites: [
    { value: 'UK', label: '英国 (UK)' },
    { value: 'DE', label: '德国 (DE)' },
  ],
  shops: [{ value: TOK_SHOP_01, label: 'SYN-01 店铺' }],
  operators: [{ value: 'op:SYN-A', label: 'Syn Operator A' }],
  developers: [{ value: 'dev:SYN-D', label: 'Syn Developer D' }],
  categoryL1: [
    { value: TOK_CAT_HOSE, label: 'Syn Hose' },
    { value: TOK_CAT_TOOLS, label: 'Syn Tools' },
  ],
  categoryL2: [
    { value: TOK_CAT_HOSE_NOZZLE, label: 'Syn Nozzle', parentValue: TOK_CAT_HOSE },
    { value: TOK_CAT_TOOLS_DRILL, label: 'Syn Drill', parentValue: TOK_CAT_TOOLS },
  ],
  ...overrides,
})

const makeListingRow = (id: string, overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  id,
  imageUrl: null,
  productName: `Syn Product ${id.slice(-4)}`,
  asin: 'B00SYN0001',
  sku: 'SYN-SKU-01',
  fnsku: 'X00SYN0001',
  categoryName: 'Syn Hose / Nozzle',
  site: 'UK',
  store: 'SYN-01',
  avgUnits7d: '12.5',
  avgUnits15d: '10.25',
  avgUnits30d: '8.75',
  ratingStar: '4.6',
  ratingCount: '230',
  salePrice: LARGE_DEC,
  currency: 'GBP',
  fbaQuantity: '120',
  status: 'onsale',
  rawStatus: '0',
  statusLabel: '在售',
  salesManager: 'Syn Operator A',
  productManager: 'Syn Developer D',
  ...overrides,
})

const makeListingsPayload = (
  rows: Record<string, unknown>[] = [
    makeListingRow(ID_ROW_A),
    makeListingRow(ID_ROW_B, {
      asin: 'B00SYN0002',
      currency: 'EUR',
      salePrice: '34.50',
      status: 'offsale',
      rawStatus: '2',
      statusLabel: '停售',
    }),
  ],
  overrides: Record<string, unknown> = {},
): Record<string, unknown> => ({
  status: 'ready',
  publishedAt: '2026-12-02T16:00:00Z',
  warnings: [],
  statusMappingAvailable: true,
  rows,
  total: 135,
  page: 1,
  pageSize: 50,
  salesMetric: 'daily_average',
  ...overrides,
})

const makeDetailPayload = (id: string, overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  status: 'ready',
  publishedAt: '2026-12-02T16:00:00Z',
  warnings: [],
  statusMappingAvailable: true,
  id,
  fee: LARGE_DEC,
  feeCurrency: 'EUR',
  feeSource: 'mart.listing_current.fba_fee',
  lengthInches: '10',
  widthInches: '5',
  heightInches: '2',
  weightPounds: '2',
  dimensionUnit: 'inches',
  weightUnit: 'pounds',
  updatedAt: '2026-12-02T12:00:00Z',
  ...overrides,
})

interface HostNode {
  tag: string
  text: string
  props: Record<string, unknown>
  parent: HostNode | null
  children: HostNode[]
  focusCalls: number
  focus: () => void
}

function createTestHost() {
  let focusedNode: HostNode | null = null
  const makeNode = (tag: string, text = ''): HostNode => {
    const el: HostNode = {
      tag,
      text,
      props: {},
      parent: null,
      children: [],
      focusCalls: 0,
      focus: () => {
        el.focusCalls += 1
        focusedNode = el
      },
    }
    return el
  }
  const detach = (el: HostNode): void => {
    if (el.parent) {
      const idx = el.parent.children.indexOf(el)
      if (idx >= 0) el.parent.children.splice(idx, 1)
      el.parent = null
    }
  }
  const renderer = createRenderer<HostNode, HostNode>({
    createElement: (tag) => makeNode(tag),
    createText: (text) => makeNode('#text', text),
    createComment: () => makeNode('#comment'),
    setText: (el, text) => {
      el.text = text
    },
    setElementText: (el, text) => {
      el.text = text
      el.children = []
    },
    setScopeId: () => {},
    patchProp: (el, key, _prev, value) => {
      el.props[key] = value
    },
    parentNode: (el) => el.parent,
    nextSibling: (el) => el.parent?.children[el.parent.children.indexOf(el) + 1] ?? null,
    insert: (el, parent, anchor) => {
      detach(el)
      el.parent = parent
      const at = anchor ? parent.children.indexOf(anchor) : -1
      parent.children.splice(at < 0 ? parent.children.length : at, 0, el)
    },
    remove: detach,
  })
  const walk = (root: HostNode): HostNode[] => [root, ...root.children.flatMap(walk)]
  const textOf = (root: HostNode): string =>
    walk(root)
      .map((n) => n.text)
      .filter(Boolean)
      .join(' ')
  return { makeNode, renderer, walk, textOf, getFocusedNode: () => focusedNode }
}

function registerHostStubs(app: ReturnType<ReturnType<typeof createTestHost>['renderer']['createApp']>): void {
  app.component('ElConfigProvider', defineComponent({ setup(_, { slots }) { return () => h('div', slots.default?.()) } }))
  app.component(
    'ElDrawer',
    defineComponent({
      props: ['modelValue', 'title', 'size', 'direction', 'appendToBody', 'destroyOnClose'],
      emits: ['update:modelValue', 'closed'],
      setup(p, { slots, emit }) {
        return () =>
          p.modelValue
            ? h(
                'aside',
                {
                  'data-el-drawer': '1',
                  title: p.title,
                  'data-size': p.size,
                  onClose: () => emit('update:modelValue', false),
                },
                [...(slots.default?.() ?? []), ...(slots.footer?.() ?? [])],
              )
            : null
      },
    }),
  )
}

let restoreFetch: (() => void) | null = null
afterEach(() => {
  restoreFetch?.()
  restoreFetch = null
})

describe('products API parsers, query serialization, and error semantics', () => {
  it('validates all 4 contract responses strictly and rejects malformed shapes or detail ID mismatches', () => {
    const overview = parseProductOverviewResponse(makeOverviewPayload({ sales30dTotal: null }))
    assert.equal(overview.asinTotal, LARGE_INT)
    assert.equal(overview.sales30dTotal, null, 'null stays null, never coerced to 0')
    assert.equal(overview.fbaSource, 'mart.fba_inventory_current.available')

    const filters = parseProductFiltersResponse(makeFiltersPayload())
    assert.equal(filters.shops[0]!.value, TOK_SHOP_01)
    assert.equal(filters.categoryL2[0]!.parentValue, TOK_CAT_HOSE)

    const listings = parseProductListingsResponse(
      makeListingsPayload([
        makeListingRow(ID_ROW_A, { status: 'unknown', rawStatus: '9', statusLabel: '未知状态(9)', salePrice: null }),
      ]),
    )
    assert.equal(listings.salesMetric, 'daily_average')
    assert.equal(listings.rows[0]!.status, 'unknown')
    assert.equal(listings.rows[0]!.salePrice, null)

    const detail = parseProductDetailResponse(
      makeDetailPayload(ID_ROW_A, {
        lengthInches: null,
        widthInches: null,
        heightInches: null,
        dimensionUnit: 'cm',
        warnings: ['源尺寸单位为 cm，未自动折算英寸'],
      }),
      ID_ROW_A,
    )
    assert.equal(detail.lengthInches, null)
    assert.equal(detail.dimensionUnit, 'cm')
    assert.equal(detail.warnings.length, 1)

    assert.throws(() => parseProductDetailResponse(makeDetailPayload(ID_ROW_B), ID_ROW_A))
    assert.throws(() => parseProductOverviewResponse(makeOverviewPayload({ asinTotal: 128 })))
    assert.throws(() => parseProductOverviewResponse(makeOverviewPayload({ fbaSource: 'wrong' })))
    assert.throws(() => parseProductListingsResponse(makeListingsPayload([], { pageSize: 30 })))
    const missingFee = makeDetailPayload(ID_ROW_A)
    delete missingFee.fee
    assert.throws(() => parseProductDetailResponse(missingFee, ID_ROW_A))
  })

  it('omits empty dimensions, clears orphan categoryL2, preserves opaque tokens verbatim, and rejects literal "all"', () => {
    assert.deepEqual(buildProductListingsQuery({}), {
      status: 'all',
      page: 1,
      pageSize: 50,
    })
    assert.deepEqual(
      buildProductListingsQuery({
        status: 'onsale',
        site: '',
        shop: TOK_SHOP_01,
        operator: '',
        categoryL1: '',
        categoryL2: TOK_CAT_HOSE_NOZZLE,
        page: 2,
        pageSize: 20,
      }),
      {
        status: 'onsale',
        shop: TOK_SHOP_01,
        page: 2,
        pageSize: 20,
      },
    )
    assert.throws(() => buildProductListingsQuery({ site: 'all' }), (err: unknown) => err instanceof ApiError)
    assert.throws(() => buildProductListingsQuery({ page: 0 }), (err: unknown) => err instanceof ApiError)
  })

  it('separates 503 DATA_UNAVAILABLE, 404 LISTING_NOT_FOUND, 400 INVALID_REQUEST, and 401 session expiry from empty data', async () => {
    const stub = stubFetch((call) => {
      if (call.url.includes('/products/overview')) {
        return jsonResponse(
          {
            title: 'DATA_UNAVAILABLE',
            message: '数据库连接暂不可用',
            detail: '数据库连接暂不可用',
            error: { code: 'DATA_UNAVAILABLE', message: '数据库连接暂不可用' },
          },
          503,
        )
      }
      if (call.url.includes('/products/listings/detail')) {
        return jsonResponse(
          {
            title: 'LISTING_NOT_FOUND',
            message: '刊登记录不存在',
            detail: '刊登记录不存在',
            error: { code: 'LISTING_NOT_FOUND', message: '刊登记录不存在' },
          },
          404,
        )
      }
      if (call.url.includes('/products/listings')) {
        return jsonResponse(
          {
            title: 'INVALID_REQUEST',
            message: '分页参数超出范围',
            detail: '分页参数超出范围',
            error: { code: 'INVALID_REQUEST', message: '分页参数超出范围' },
          },
          400,
        )
      }
      return jsonResponse({ title: 'loginRequired', detail: 'Session expired' }, 401)
    })
    restoreFetch = stub.restore

    const err503 = await fetchProductOverview(new AbortController().signal).catch((e: unknown) => e)
    const fail503 = toProductFailure(err503)
    assert.equal(fail503.kind, 'unavailable')
    assert.equal(fail503.code, 'DATA_UNAVAILABLE')
    assert.equal(fail503.serverMessage, '数据库连接暂不可用')

    const err404 = await fetchProductDetail(ID_ROW_A, new AbortController().signal).catch((e: unknown) => e)
    const fail404 = toProductFailure(err404)
    assert.equal(fail404.kind, 'notFound')
    assert.equal(fail404.code, 'LISTING_NOT_FOUND')

    const err400 = await fetchProductListings({ page: 1 }, new AbortController().signal).catch((e: unknown) => e)
    const fail400 = toProductFailure(err400)
    assert.equal(fail400.kind, 'invalidRequest')
    assert.equal(fail400.code, 'INVALID_REQUEST')

    const err401 = await fetchProductFilters(new AbortController().signal).catch((e: unknown) => e)
    assert.ok(err401 instanceof ApiError)
    assert.equal(err401.code, LOGIN_REQUIRED)
  })
})

describe('products exact >2^53 string formatting, unit conversion, and tab load rules', () => {
  it('preserves exact decimal/count strings above 2^53, negative values, null != 0, and known/unknown currencies', () => {
    assert.equal(formatRawMetric(null), '—')
    assert.equal(formatRawMetric('0'), '0')
    assert.equal(formatRawMetric('-0.00'), '0')
    assert.equal(formatRawMetric('12.50'), '12.5')
    assert.equal(formatRawMetric(LARGE_INT), '9,007,199,254,740,993')
    assert.equal(formatRawMetric(LARGE_DEC), '9,007,199,254,740,993.01')
    assert.equal(formatRawMetric(`-${LARGE_DEC}25`), '-9,007,199,254,740,993.0125')

    assert.equal(formatLocalMoney(null, 'GBP'), '—')
    assert.equal(formatLocalMoney('0', 'USD'), '$0.00 USD')
    assert.equal(formatLocalMoney(LARGE_DEC, 'GBP'), '£9,007,199,254,740,993.01 GBP')
    assert.equal(formatLocalMoney(`-${LARGE_DEC}`, 'EUR'), '-€9,007,199,254,740,993.01 EUR')
    assert.equal(formatLocalMoney('1200', 'JPY'), '¥1,200 JPY')
    assert.equal(formatLocalMoney(LARGE_INT, 'PLN'), '9,007,199,254,740,993.00 PLN')
    assert.ok(formatLocalMoney(LARGE_DEC, null).startsWith('9,007,199,254,740,993.01 ('))
    assert.ok(formatLocalMoney(LARGE_DEC, null).includes(t('products.meta.currencyUnstated')))
    assert.equal(formatRawMoneyTitle(LARGE_DEC, 'GBP'), `${LARGE_DEC} GBP`)
    assert.equal(formatRawMoneyTitle(null, 'GBP'), undefined)

    assert.equal(formatSharePercent('0.625'), '62.5%')
    assert.equal(formatSharePercent('0.0005'), '0.05%')
    assert.equal(formatSharePercent(null), '—')
    assert.equal(formatInchesAsCm('10'), '25.40 cm')
    assert.equal(formatInchesAsCm(null), '—')
    assert.equal(formatPoundsAsKg('2'), '0.907 kg')
    assert.equal(formatPoundsAsKg(null), '—')
    assert.equal(formatOriginalImperial(LARGE_DEC, 'in'), '9,007,199,254,740,993.01 in')
    assert.equal(formatOriginalImperial(null, 'in'), '—')
  })

  it('validates tab params strictly and separates overview vs listings load needs', () => {
    assert.equal(parseProductsTabParam(undefined), 'overview')
    assert.equal(parseProductsTabParam(''), 'overview')
    assert.equal(parseProductsTabParam('overview'), 'overview')
    assert.equal(parseProductsTabParam('listings'), 'listings')
    assert.equal(parseProductsTabParam('bogus'), null)
    assert.equal(parseProductsTabParam(['overview']), null)

    assert.deepEqual(
      resolveProductsTabLoadNeeds('listings', { overview: 'idle', filters: 'idle', listings: 'idle' }),
      { loadOverview: false, loadFilters: true, loadListings: true },
    )
    assert.deepEqual(
      resolveProductsTabLoadNeeds('overview', { overview: 'idle', filters: 'idle', listings: 'idle' }),
      { loadOverview: true, loadFilters: false, loadListings: false },
    )
  })
})

describe('ProductsView lazy requests, route-leave guard, numeric operator retention, ARIA/focus, and InspectorDrawer detail isolation', () => {
  it('loads ONLY filters+listings on direct listings, isolates detail requests via InspectorDrawer, retains numeric operators & >2^53 values, and moves focus on tab arrow keys', async () => {
    let resolveDetailA!: (res: Response) => void
    let resolveDetailB!: (res: Response) => void
    const abortedUrls: string[] = []

    const originalFetch = globalThis.fetch
    const calls: string[] = []
    globalThis.fetch = ((input: unknown, init?: { signal?: AbortSignal }) => {
      const url = String(input)
      calls.push(url)
      return new Promise<Response>((resolve, reject) => {
        const signal = init?.signal
        const onAbort = (): void => {
          abortedUrls.push(url)
          reject(new DOMException('Aborted', 'AbortError'))
        }
        if (signal?.aborted) return onAbort()
        signal?.addEventListener('abort', onAbort, { once: true })

        if (url.includes('/products/overview')) {
          resolve(jsonResponse(makeOverviewPayload()))
          return
        }
        if (url.includes('/products/filters')) {
          resolve(jsonResponse(makeFiltersPayload()))
          return
        }
        if (url.includes('/products/listings/detail')) {
          if (url.includes(encodeURIComponent(ID_ROW_A))) {
            resolveDetailA = resolve
          } else {
            resolveDetailB = resolve
          }
          return
        }
        if (url.includes('/products/listings')) {
          resolve(jsonResponse(makeListingsPayload()))
          return
        }
        reject(new Error(`Unexpected URL: ${url}`))
      })
    }) as typeof fetch
    restoreFetch = () => {
      globalThis.fetch = originalFetch
    }

    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        {
          path: '/overview/products/:tab?',
          name: 'products',
          component: ProductsView,
          beforeEnter: (to) => {
            const tab = to.params.tab
            if (tab === undefined || tab === '' || tab === 'overview' || tab === 'listings') return true
            return { name: 'products', query: to.query, replace: true }
          },
        },
        {
          path: '/sales',
          name: 'sales',
          component: defineComponent({ setup: () => () => h('div', 'SALES_VIEW') }),
        },
      ],
    })
    await router.push('/overview/products/listings')
    await router.isReady()

    const { makeNode, renderer, walk, textOf, getFocusedNode } = createTestHost()
    const root = makeNode('root')
    const app = renderer.createApp({
      render: () =>
        h(RouterView, null, {
          default: ({ Component }: { Component: unknown }) =>
            Component ? h(Component as never, { key: String(router.currentRoute.value.name ?? '') }) : null,
        }),
    })
    app.use(router)
    registerHostStubs(app)
    app.mount(root)

    try {
      await sleep(20)
      await nextTick()

      // 1) Direct listings tab never calls /products/overview; renders exact >2^53 salePrice + raw title; connects tab/tabpanel ARIA
      assert.equal(calls.some((u) => u.includes('/products/overview')), false, 'direct listings must not load overview')
      assert.equal(calls.some((u) => u.includes('/products/listings/detail')), false, 'detail is strictly lazy')
      assert.ok(textOf(root).includes('£9,007,199,254,740,993.01 GBP'), 'exact >2^53 salePrice rendered in table')
      assert.ok(walk(root).some((n) => n.props.title === `${LARGE_DEC} GBP`), 'raw salePrice title preserved')

      const listingsTabBtn = walk(root).find((n) => n.props.id === 'pd-tab-listings')!
      const listingsPanel = walk(root).find((n) => n.props.id === 'pd-tabpanel-listings')!
      assert.equal(listingsTabBtn.props['aria-controls'], 'pd-tabpanel-listings')
      assert.equal(listingsPanel.props.role, 'tabpanel')
      assert.equal(listingsPanel.props['aria-labelledby'], 'pd-tab-listings')

      // 2) Hierarchy filter: selecting L1 submits exact token; changing L1 clears L2
      const catL1Select = walk(root).find((n) => n.tag === 'select' && n.props.id === 'pd-filter-cat-l1')!
      ;(catL1Select.props.onChange as (e: unknown) => void)({ target: { value: TOK_CAT_HOSE } })
      await sleep(15)
      await nextTick()
      assert.ok(calls.at(-1)!.includes(`categoryL1=${encodeURIComponent(TOK_CAT_HOSE)}`))

      const catL2Select = walk(root).find((n) => n.tag === 'select' && n.props.id === 'pd-filter-cat-l2')!
      assert.equal(catL2Select.props.disabled, false)
      ;(catL2Select.props.onChange as (e: unknown) => void)({ target: { value: TOK_CAT_HOSE_NOZZLE } })
      await sleep(15)
      await nextTick()
      assert.ok(calls.at(-1)!.includes(`categoryL2=${encodeURIComponent(TOK_CAT_HOSE_NOZZLE)}`))

      ;(catL1Select.props.onChange as (e: unknown) => void)({ target: { value: TOK_CAT_TOOLS } })
      await sleep(15)
      await nextTick()
      assert.equal(calls.at(-1)!.includes('categoryL2='), false, 'child category cleared when root changes')

      // 3) Lazy detail via InspectorDrawer (ElDrawer): switching Row A -> Row B aborts Row A and never leaks Row A fee
      assert.equal(walk(root).some((n) => n.props['data-el-drawer'] === '1'), false, 'ElDrawer closed before detail click')
      const detailBtns = walk(root).filter(
        (n) => n.tag === 'button' && textOf(n).trim() === t('products.action.detail'),
      )
      ;(detailBtns[0]!.props.onClick as () => void)()
      await nextTick()
      assert.equal(walk(root).some((n) => n.props['data-el-drawer'] === '1'), true, 'InspectorDrawer opens ElDrawer')

      ;(detailBtns[1]!.props.onClick as () => void)()
      await nextTick()
      assert.ok(abortedUrls.some((u) => u.includes(encodeURIComponent(ID_ROW_A))), 'Row A detail request aborted')

      resolveDetailA?.(jsonResponse(makeDetailPayload(ID_ROW_A, { fee: '9.99', feeCurrency: 'GBP' })))
      await sleep(10)
      await nextTick()
      assert.equal(textOf(root).includes('£9.99 GBP'), false, 'stale Row A fee never appears under Row B')

      resolveDetailB(
        jsonResponse(
          makeDetailPayload(ID_ROW_B, {
            fee: LARGE_DEC,
            feeCurrency: 'EUR',
            lengthInches: null,
            widthInches: null,
            heightInches: null,
            dimensionUnit: 'cm',
            warnings: ['源尺寸单位 cm 未自动换算'],
          }),
        ),
      )
      await sleep(15)
      await nextTick()
      const drawerNode = walk(root).find((n) => n.props['data-el-drawer'] === '1')!
      assert.ok(textOf(drawerNode).includes('€9,007,199,254,740,993.01 EUR'), 'exact >2^53 fee rendered in drawer')
      assert.ok(walk(drawerNode).some((n) => n.props.title === `${LARGE_DEC} EUR`), 'raw fee title preserved in drawer')
      assert.ok(textOf(drawerNode).includes('源尺寸单位 cm 未自动换算'))

      // Closing ElDrawer via update:modelValue(false) closes detail state cleanly
      ;(drawerNode.props.onClose as () => void)()
      await nextTick()
      assert.equal(walk(root).some((n) => n.props['data-el-drawer'] === '1'), false, 'InspectorDrawer closed cleanly')

      // 4) ArrowLeft on tablist switches to overview AND moves focus to #pd-tab-overview; numeric operator '99881' hidden & >2^53 ASIN count retained
      const tablist = walk(root).find((n) => n.props.role === 'tablist')!
      let keyPrevented = false
      ;(tablist.props.onKeydown as (e: unknown) => void)({
        key: 'ArrowLeft',
        preventDefault: () => {
          keyPrevented = true
        },
      })
      await sleep(25)
      await nextTick()
      assert.equal(keyPrevented, true)
      assert.equal(router.currentRoute.value.path, '/overview/products')
      assert.equal(getFocusedNode()?.props.id, 'pd-tab-overview', 'keyboard focus moved to newly selected overview tab')

      const overviewPanel = walk(root).find((n) => n.props.id === 'pd-tabpanel-overview')!
      assert.equal(overviewPanel.props.role, 'tabpanel')
      const overviewText = textOf(overviewPanel)
      assert.ok(overviewText.includes('9,007,199,254,740,993'), 'exact >2^53 asinTotal rendered on overview')
      assert.ok(walk(overviewPanel).some((n) => n.props.title === LARGE_INT), 'raw >2^53 asinTotal title preserved')
      assert.ok(!overviewText.includes('99881'), 'numeric fallback operatorName 99881 is not shown (no readable name)')
      assert.ok(overviewText.includes(t('products.overview.operatorCount', { count: 2 })), 'only the 2 named operators are listed')

      // 5) ArrowRight moves back to listings -> focus moves to #pd-tab-listings and filter state is preserved
      const tablistOnOverview = walk(root).find((n) => n.props.role === 'tablist')!
      ;(tablistOnOverview.props.onKeydown as (e: unknown) => void)({
        key: 'ArrowRight',
        preventDefault: () => {},
      })
      await sleep(25)
      await nextTick()
      assert.equal(router.currentRoute.value.path, '/overview/products/listings')
      assert.equal(getFocusedNode()?.props.id, 'pd-tab-listings', 'keyboard focus moved to newly selected listings tab')
      const restoredCatL1 = walk(root).find((n) => n.tag === 'select' && n.props.id === 'pd-filter-cat-l1')!
      assert.equal(restoredCatL1.props.value, TOK_CAT_TOOLS, 'filter state preserved across tab switches')
    } finally {
      app.unmount()
    }
  })

  it('aborts pending requests and issues ZERO overview/listings requests when leaving products route', async () => {
    const abortedOnLeave: string[] = []
    const calls: string[] = []
    const originalFetch = globalThis.fetch
    globalThis.fetch = ((input: unknown, init?: { signal?: AbortSignal }) => {
      const url = String(input)
      calls.push(url)
      return new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal
        const onAbort = (): void => {
          abortedOnLeave.push(url)
          reject(new DOMException('Aborted', 'AbortError'))
        }
        if (signal?.aborted) return onAbort()
        signal?.addEventListener('abort', onAbort, { once: true })
        // Keep filters & listings pending while user navigates away to /sales
      })
    }) as typeof fetch
    restoreFetch = () => {
      globalThis.fetch = originalFetch
    }

    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/overview/products/:tab?', name: 'products', component: ProductsView },
        { path: '/sales', name: 'sales', component: defineComponent({ setup: () => () => h('div', 'SALES') }) },
      ],
    })
    await router.push('/overview/products/listings')
    await router.isReady()

    const { makeNode, renderer } = createTestHost()
    const root = makeNode('root')
    const app = renderer.createApp({
      render: () =>
        h(RouterView, null, {
          default: ({ Component }: { Component: unknown }) =>
            Component ? h(Component as never, { key: String(router.currentRoute.value.name ?? '') }) : null,
        }),
    })
    app.use(router)
    registerHostStubs(app)
    app.mount(root)

    try {
      await sleep(15)
      await nextTick()
      assert.equal(calls.length, 2, 'only filters + listings started')
      assert.equal(calls.some((u) => u.includes('/products/overview')), false)

      // Navigate away from /overview/products/listings to /sales (route.name='sales', params.tab=undefined)
      await router.push('/sales')
      await sleep(15)
      await nextTick()

      assert.equal(
        calls.some((u) => u.includes('/products/overview')),
        false,
        'leaving products route must NEVER trigger a hidden overview request',
      )
      assert.equal(calls.length, 2, 'zero new requests fired during route departure')
      assert.equal(abortedOnLeave.length, 2, 'both pending listings/filters requests aborted cleanly on leave')
    } finally {
      app.unmount()
    }
  })
})

describe('navigation, legacy /listings retention, i18n parity, and token-only CSS invariants', () => {
  it('places products right after period overview while keeping /listings intact under basic data', () => {
    const overviewGroup = NAVIGATION.find((g) => g.labelKey === 'nav.group.overview')!
    assert.deepEqual(
      groupItems(overviewGroup).map((item) => item.routeName),
      ['overview', 'products', 'overview-anomalies'],
    )
    assert.equal(t('nav.products'), '产品总览')

    const catalogGroup = NAVIGATION.find((g) => g.labelKey === 'nav.group.catalog')!
    assert.ok(
      groupItems(catalogGroup).some((item) => item.routeName === 'listings'),
      'existing listings item remains under basic data',
    )

    const routerSrc = readFileSync('src/router/index.ts', 'utf8')
    assert.ok(routerSrc.includes("path: '/overview/products/:tab?'") && routerSrc.includes("name: 'products'"))
    assert.ok(routerSrc.includes("path: '/listings'") && routerSrc.includes("name: 'listings'"))
  })

  it('maintains en/zh-CN i18n parity, InspectorDrawer usage, and zero raw color literals or operator-hiding helpers', () => {
    assert.deepEqual(Object.keys(zhCNProducts).sort(), Object.keys(enProducts).sort())
    for (const [k, v] of Object.entries(zhCNProducts)) assert.ok(v.length > 0, `zhCNProducts[${k}]`)
    for (const [k, v] of Object.entries(enProducts)) assert.ok(v.length > 0, `enProducts[${k}]`)

    const formatSrc = readFileSync('src/views/products/productsFormat.ts', 'utf8')
    assert.doesNotMatch(formatSrc, /filterVisibleOverviewOperators|isNumericOnlyOperatorLabel/)

    const drawerSrc = readFileSync('src/views/products/ListingEnrichedDrawer.vue', 'utf8')
    assert.ok(drawerSrc.includes('InspectorDrawer'), 'uses shared InspectorDrawer modal focus trap')
    assert.doesNotMatch(drawerSrc, /aria-modal="true"/)

    const css = readFileSync('src/views/products/products.css', 'utf8')
    assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b|rgba?\(/)
    assert.doesNotMatch(css, /border-radius:\s*(?:4|6)px\b/)

    for (const file of ['ProductsView.vue', 'ProductOverviewTab.vue', 'ProductListingsTab.vue', 'ListingEnrichedDrawer.vue']) {
      const vueSrc = readFileSync(`src/views/products/${file}`, 'utf8')
      assert.doesNotMatch(vueSrc, /@workbench\/contracts|D:\\Amazon工作台|D:\/Amazon工作台/)
      assert.doesNotMatch(vueSrc, /#[0-9a-fA-F]{3,8}\b|rgba?\(/)
    }
  })
})
