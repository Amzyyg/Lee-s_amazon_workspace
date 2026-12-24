// Route dictionary checks for the on-demand i18n slices (phase-A plan item 9 + round-two non-Agent reductions).
// Runs WITHOUT tests/i18n-fixture.ts, so the only dictionaries present at startup are the eager ones plus what the
// router's own mapping loads for a route.
// SYNTHETIC-free: it reads the real sources and the real message tables; it never contacts the network or the API.
import assert from 'node:assert/strict'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { posix } from 'node:path'
import { describe, it } from 'node:test'
import { loadedMessageFamilies, loadMessageFamilies, t, type MessageFamily, type MessageKey } from '../src/i18n'

/** The application's lazy slices, in its own order (mirrors src/i18n/index.ts familyOrder). */
const ALL_SLICES: readonly MessageFamily[] = [
  'advertising', 'sales', 'inventory', 'catalog', 'platform', 'collection',
  'parityAdvertising', 'paritySales', 'parityInventory', 'parityOverview', 'parityCollection',
  'operations', 'competitor', 'sharedServices', 'models', 'promotions',
  'anomalies', 'jev', 'diagnostics', 'goals', 'aging', 'dailyReview',
  'fbaDistribution', 'fbaWorkspace', 'domesticWorkspace', 'overviewWorkspace',
  'salesPersonnel', 'amazonMonitor', 'tools', 'products',
]
/** Routes whose text is entirely eager: the Agent workspaces (business-agent, agent-console) and the login page (auth table). */
const EAGER_ONLY_ROUTES = ['business-agent', 'agent-console', 'login']

const FAMILY_FILES: Record<MessageFamily, string> = {
  advertising: '../src/i18n/zh-CN.base.advertising.ts',
  sales: '../src/i18n/zh-CN.base.sales.ts',
  inventory: '../src/i18n/zh-CN.base.inventory.ts',
  catalog: '../src/i18n/zh-CN.base.catalog.ts',
  platform: '../src/i18n/zh-CN.base.platform.ts',
  collection: '../src/i18n/zh-CN.base.collection.ts',
  parityAdvertising: '../src/i18n/zh-CN.parity.advertising.ts',
  paritySales: '../src/i18n/zh-CN.parity.sales.ts',
  parityInventory: '../src/i18n/zh-CN.parity.inventory.ts',
  parityOverview: '../src/i18n/zh-CN.parity.overview.ts',
  parityCollection: '../src/i18n/zh-CN.parity.collection.ts',
  operations: '../src/i18n/zh-CN.operations.ts',
  competitor: '../src/i18n/zh-CN.competitor.ts',
  sharedServices: '../src/i18n/zh-CN.sharedServices.ts',
  models: '../src/i18n/zh-CN.models.ts',
  promotions: '../src/i18n/zh-CN.promotions.ts',
  anomalies: '../src/i18n/zh-CN.anomalies.ts',
  jev: '../src/i18n/zh-CN.jev.ts',
  diagnostics: '../src/i18n/zh-CN.diagnostics.ts',
  goals: '../src/i18n/zh-CN.goals.ts',
  aging: '../src/i18n/zh-CN.aging.ts',
  dailyReview: '../src/i18n/zh-CN.dailyReview.ts',
  fbaDistribution: '../src/i18n/zh-CN.fbaDistribution.ts',
  fbaWorkspace: '../src/i18n/fbaWorkspace.ts',
  domesticWorkspace: '../src/i18n/domesticWorkspace.ts',
  overviewWorkspace: '../src/i18n/overviewWorkspace.ts',
  salesPersonnel: '../src/i18n/zh-CN.salesPersonnel.ts',
  amazonMonitor: '../src/i18n/zh-CN.amazonMonitor.ts',
  tools: '../src/i18n/zh-CN.tools.ts',
  products: '../src/i18n/zh-CN.products.ts',
}

const raw = import.meta.glob('../src/**/*.{ts,vue}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const source = (path: string): string | undefined => raw[path.replace(/^src\//, '../src/')]
const routerSource = (): string => {
  const text = source('src/router/index.ts')
  assert.ok(text !== undefined, 'the router must be readable as raw text')
  return text
}

/** ROUTE_FAMILIES from the router itself, so this suite follows the application's own mapping. */
function routeFamilies(): Record<string, MessageFamily[]> {
  const block = /const ROUTE_FAMILIES: Record<string, readonly MessageFamily\[\]> = \{([\s\S]*?)\n\}/.exec(routerSource())
  assert.ok(block !== null, 'router/index.ts must declare ROUTE_FAMILIES')
  const map: Record<string, MessageFamily[]> = {}
  for (const entry of block[1]!.matchAll(/(?:'([^']+)'|([a-zA-Z][\w-]*)):\s*\[([^\]]*)\]/g)) {
    map[entry[1] ?? entry[2]!] = [...entry[3]!.matchAll(/'([^']+)'/g)].map((m) => m[1] as MessageFamily)
  }
  return map
}

/** route name -> lazy component module, from the router's own route records. */
function routeModules(): Map<string, string> {
  const map = new Map<string, string>()
  for (const m of routerSource().matchAll(/name: '([^']+)',\s*\n\s*component: \(\) => import\('([^']+)'\)/g)) {
    map.set(m[1]!, posix.normalize(posix.join('src/router', m[2]!)))
  }
  return map
}

/** Every module a route's component reaches through relative static or dynamic imports (i18n tables excluded). */
function moduleGraph(entry: string): string[] {
  const seen = new Set<string>()
  const visit = (file: string): void => {
    if (seen.has(file) || !existsSync(file) || file.startsWith('src/i18n/')) return
    seen.add(file)
    for (const m of readFileSync(file, 'utf8').matchAll(/(?:from\s+|import\s*\(\s*)['"](\.{1,2}\/[^'"]+)['"]/g)) {
      const base = posix.normalize(posix.join(posix.dirname(file), m[1]!))
      for (const candidate of [base, `${base}.ts`, `${base}.vue`, `${base}/index.ts`]) {
        if (existsSync(candidate) && statSync(candidate).isFile()) { visit(candidate); break }
      }
    }
  }
  visit(entry)
  return [...seen]
}

const entry = /^\s*['"]([a-zA-Z0-9]+(?:\.[a-zA-Z0-9]+)+)['"]\s*:\s*(['"])(.*)\2,?\s*$/

/** Keys of every English source table, including dual-locale workspace/auth files, for placeholder parity. */
const english = new Map<string, string>()
for (const [path, text] of Object.entries(raw)) {
  if (!/^\.\.\/src\/i18n\/en(\.[a-zA-Z]+)?\.ts$/.test(path) || /en\.parity|en\.agent/.test(path)) continue
  for (const line of text.split('\n')) { const m = entry.exec(line); if (m) english.set(m[1]!, m[3]!) }
}
for (const path of ['../src/i18n/en.parity.ts', '../src/i18n/en.agent.ts']) {
  for (const line of (raw[path] ?? '').split('\n')) { const m = entry.exec(line); if (m) english.set(m[1]!, m[3]!) }
}
for (const path of ['../src/i18n/fbaWorkspace.ts', '../src/i18n/domesticWorkspace.ts', '../src/i18n/overviewWorkspace.ts', '../src/i18n/auth.ts']) {
  const text = raw[path] ?? ''
  const enSlice = text.slice(0, text.indexOf('export const zhCN'))
  for (const line of enSlice.split('\n')) { const m = entry.exec(line); if (m) english.set(m[1]!, m[3]!) }
}

function keysInZhFile(path: string): Set<string> {
  const text = raw[path] ?? ''
  const zhStart = text.indexOf('export const zhCN')
  const slice = zhStart >= 0 ? text.slice(zhStart) : text
  const keys = new Set<string>()
  for (const line of slice.split('\n')) {
    const m = entry.exec(line)
    if (m) keys.add(m[1]!)
  }
  return keys
}

const SHELL_LABELS: readonly MessageKey[] = [
  'app.name', 'shell.navigation', 'shell.closeTab', 'nav.group.overview', 'nav.overview', 'nav.campaigns',
  'nav.data', 'agent.nav.chat', 'promo.title', 'amz.nav', 'sp.nav', 'models.title', 'tools.wordRepeater.title',
  'auth.login.title', 'nav.businessDiagnostics', 'bd.title', 'bd.asin.tabTitle', 'nav.dailyReview', 'dr.title',
  'nav.anomalies', 'anomalies.title', 'sp.title', 'nav.group.goals', 'nav.performanceGoals', 'pg.title',
  'nav.inventoryAging', 'nav.products', 'products.title', 'nav.group.operations', 'nav.operations', 'ops.title',
  'ops.projects.label', 'ops.rail.loading', 'ops.rail.unreadable', 'nav.group.mcpServices', 'nav.mcpCredentials',
  'nav.mcpActivity', 'mcpsvc.credentials.title', 'mcpsvc.activity.title', 'nav.group.tools',
]

describe('route dictionaries', () => {
  it('renders shell, navigation, route titles, auth and Agent text before any page slice loads', () => {
    assert.deepEqual(loadedMessageFamilies(), [], 'nothing may be registered before the first route is entered')
    const navSource = source('src/config/navigation.ts') ?? ''
    const navKeys = [...navSource.matchAll(/labelKey:\s*'([^']+)'/g)].map((m) => m[1] as MessageKey)
    const metaKeys = [...routerSource().matchAll(/(?:titleKey|sectionKey):\s*'([^']+)'/g)].map((m) => m[1] as MessageKey)
    const eagerChecks = new Set<MessageKey>([...SHELL_LABELS, ...navKeys, ...metaKeys])
    for (const key of eagerChecks) {
      const value = t(key)
      assert.equal(typeof value, 'string', `${key} must be eager`)
      assert.ok(value !== '' && value !== key, `${key} must be an eager translation, not a raw key`)
    }
    // Verify eagerRouteShell values match their lazy source tables verbatim (zero drift).
    const indexText = source('src/i18n/index.ts') ?? ''
    const eagerBlock = /const eagerRouteShell:[\s\S]*?=\s*\{([\s\S]*?)\n\}/.exec(indexText)
    assert.ok(eagerBlock !== null, 'src/i18n/index.ts must declare eagerRouteShell')
    const eagerEntries = [...eagerBlock[1]!.matchAll(/^\s*'([^']+)':\s*'([^']+)',?\s*$/gm)]
    assert.ok(eagerEntries.length >= 30, 'eagerRouteShell should hold shell/nav/title keys of lazy families')
    const lazyValues = new Map<string, string>()
    for (const file of Object.values(FAMILY_FILES)) {
      const text = raw[file] ?? ''
      const zhStart = text.indexOf('export const zhCN')
      for (const line of (zhStart >= 0 ? text.slice(zhStart) : text).split('\n')) {
        const m = entry.exec(line)
        if (m) lazyValues.set(m[1]!, m[3]!)
      }
    }
    for (const [, key, eagerVal] of eagerEntries) {
      assert.equal(eagerVal, lazyValues.get(key!), `eagerRouteShell[${key}] must match its lazy source table verbatim`)
    }
  })

  it('covers every route\'s own modules using only eager keys plus that route\'s declared slices (order-independent)', () => {
    const families = routeFamilies()
    const modules = routeModules()
    assert.ok(Object.keys(families).length > 20)
    const eagerKeys = new Set<string>([
      ...keysInZhFile('../src/i18n/zh-CN.ts'),
      ...keysInZhFile('../src/i18n/zh-CN.parity.ts'),
      ...keysInZhFile('../src/i18n/zh-CN.agent.ts'),
      ...keysInZhFile('../src/i18n/auth.ts'),
      ...SHELL_LABELS,
    ])
    const sliceKeys = new Map<MessageFamily, Set<string>>(
      ALL_SLICES.map((family) => [family, keysInZhFile(FAMILY_FILES[family])]),
    )
    const missing: string[] = []
    for (const [route, own] of modules) {
      const slices = families[route]
      if (slices === undefined) { assert.ok(EAGER_ONLY_ROUTES.includes(route), `route ${route} declares no message slices`); continue }
      const allowed = new Set(eagerKeys)
      for (const slice of slices) for (const k of sliceKeys.get(slice) ?? []) allowed.add(k)
      for (const file of moduleGraph(own)) {
        for (const m of readFileSync(file, 'utf8').matchAll(/['"`]([a-zA-Z0-9]+(?:\.[a-zA-Z0-9]+)+)['"`]/g)) {
          if (english.has(m[1]!) && !allowed.has(m[1]!)) missing.push(`${route}: ${m[1]} (${file})`)
        }
      }
    }
    assert.deepEqual(missing, [], 'load the missing slice for these routes (src/router/index.ts ROUTE_FAMILIES)')
  })

  it('exercises direct-route and cross-route runtime translations, interpolation and concurrent deduplication', async () => {
    const families = routeFamilies()
    // Direct entry to daily-review requires diagnostics + dailyReview + jev (cross-route consumers).
    await Promise.all([
      loadMessageFamilies(families['daily-review']!),
      loadMessageFamilies(families['daily-review']!),
    ])
    assert.equal(t('dr.title'), '每日经营复盘')
    assert.equal(t('bd.toolbar.shop'), '店铺')
    assert.equal(t('jev.action', { count: 12 }), 'JEV 判断本页（12）')
    assert.equal(loadedMessageFamilies().filter((f) => f === 'dailyReview').length, 1)

    // Cross-route: adv-campaign-detail needs jev + models (translation tools) without loading operations or diagnostics.
    await loadMessageFamilies(families['adv-campaign-detail']!)
    assert.equal(t('translate.partial', { count: 3 }), '3 个搜索词翻译失败。')
    assert.equal(t('jev.column.semantic'), '词义判断')

    // Cross-route: sales needs anomalies; performance-goals needs diagnostics + goals.
    await loadMessageFamilies(families.sales!)
    assert.equal(t('anomalies.streak.days', { days: 4 }), '4 天')
    await loadMessageFamilies(families['performance-goals']!)
    assert.equal(t('pg.title'), '业绩管理')
    assert.equal(t('bd.trend.prevWeek'), '上周同日')

    // Cross-route: fba-inventory + domestic-inventory share aging + own workspaces; fba-transit needs parityInventory; mcp-credentials shares operations.
    await loadMessageFamilies(families['fba-transit']!)
    assert.equal(t('fbaTransit.error.notEnabled'), '服务器尚未启用运输时效数据（加工表未安装）。')
    await loadMessageFamilies(families['fba-inventory']!)
    assert.equal(t('fba.group.aging'), '库龄数量')
    assert.equal(t('fbw.evidence.limit', { limit: 50 }), '最多展示 50 条事件，当日核对使用完整流水依据。')
    await loadMessageFamilies(families['mcp-credentials']!)
    assert.equal(t('ops.cancel'), '取消')
    assert.equal(t('mcpsvc.credentials.title'), '服务密钥')

    // Direct remaining fast-path and standalone families.
    for (const route of ['amazon-monitor', 'sales-personnel', 'promotion-calendar', 'tools-word-repeater', 'products', 'operations', 'overview'] as const) {
      await loadMessageFamilies(families[route]!)
    }
    assert.equal(t('amz.tab.shop'), '店铺')
    assert.equal(t('sp.title'), '销售人员分配')
    assert.equal(t('promo.title'), '促销日历')
    assert.equal(t('tools.wordRepeater.title'), '叠词生成器')
    assert.equal(t('products.title'), '产品总览')
  })

  it('resolves every key a route\'s own modules use once its slices are loaded', async () => {
    const families = routeFamilies()
    const modules = routeModules()
    const missing: string[] = []
    for (const [route, own] of modules) {
      const slices = families[route]
      if (slices === undefined) { assert.ok(EAGER_ONLY_ROUTES.includes(route), `route ${route} declares no message slices`); continue }
      await loadMessageFamilies(slices)
      const keys = new Set<string>()
      for (const file of moduleGraph(own)) {
        for (const m of readFileSync(file, 'utf8').matchAll(/['"`]([a-zA-Z0-9]+(?:\.[a-zA-Z0-9]+)+)['"`]/g)) {
          if (english.has(m[1]!)) keys.add(m[1]!)
        }
      }
      for (const key of keys) {
        if (t(key as MessageKey) === undefined) missing.push(`${route}: ${key}`)
      }
    }
    assert.deepEqual(missing, [], 'load the missing slice for these routes (src/router/index.ts ROUTE_FAMILIES)')
  })

  it('keeps every English key translated with the same placeholders', async () => {
    await loadMessageFamilies(ALL_SLICES)
    const problems: string[] = []
    const placeholders = (value: string): string => [...value.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).sort().join(',')
    for (const [key, value] of english) {
      const chinese = t(key as MessageKey)
      if (chinese === undefined) { problems.push(`${key}: missing`); continue }
      if (placeholders(chinese) !== placeholders(value)) problems.push(`${key}: placeholders {${placeholders(value)}} vs {${placeholders(chinese)}}`)
    }
    assert.deepEqual(problems.slice(0, 20), [])
  })

  it('covers every route a redirect can land on', () => {
    const families = routeFamilies()
    const router = routerSource()
    const targets = [...router.matchAll(/redirect:\s*\{?\s*name:\s*'([^']+)'/g)].map((m) => m[1]!)
    const redirected = [...router.matchAll(/name: '([^']+)',\s*redirect/g)].map((m) => m[1]!)
    assert.deepEqual(redirected, ['adv-terms', 'category-research', 'product-research', 'voc-analysis'])
    for (const target of new Set([...targets, 'domestic-inventory', 'tools-word-repeater', 'adv-campaigns'])) {
      assert.ok(families[target] !== undefined, `redirect target ${target} must load its dictionaries`)
    }
    assert.ok(EAGER_ONLY_ROUTES.includes('agent-console'), 'legacy agent redirect target agent-console must stay eager')
    const legacyAgents = [
      ['category-research', 'category'],
      ['product-research', 'product'],
      ['voc-analysis', 'voc'],
    ] as const
    const seenAgents = new Set<string>()
    for (const [legacyName, agentParam] of legacyAgents) {
      const m = new RegExp(
        `name: '${legacyName}',\\s*redirect: \\(to\\) => \\(\\{ name: 'agent-console', params: \\{ agent: '([^']+)' \\}, query: to\\.query, replace: true \\}\\)`,
      ).exec(router)
      assert.ok(m !== null, `${legacyName} must redirect to agent-console with query forwarding`)
      assert.equal(m[1], agentParam)
      seenAgents.add(m[1]!)
    }
    assert.equal(seenAgents.size, 3)
  })
})
