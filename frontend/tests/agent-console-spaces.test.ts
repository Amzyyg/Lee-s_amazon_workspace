import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createRenderer, defineComponent, h, nextTick, ref } from 'vue'
import ConsoleHome from '../src/views/agent/console/ConsoleHome.vue'
import ConsoleLeftRail from '../src/views/agent/console/ConsoleLeftRail.vue'
import {
  buildPackageStatusCard,
  buildResearchStatusCard,
  buildVocStatusCard,
  CONSOLE_SPACES,
  defaultAgentForSpace,
  filterHistoryBySpace,
  mapSessionRailStatus,
  resolveSpaceForMode,
  selectCoreColumns,
  spaceForAgent,
  spaceForPackage,
  type ConsoleSpaceId,
} from '../src/views/agent/console/consoleSpaces'
import type { InternalQueryColumn } from '../src/views/agent/console/internalData'
import type { PackageRecord, PackageScalar } from '../src/views/agent/console/packageTypes'

const rawSources = import.meta.glob(
  [
    '../src/views/agent/console/AgentConsoleView.vue',
    '../src/views/agent/console/ConsoleLeftRail.vue',
    '../src/views/agent/console/ConsoleSpaceBanner.vue',
    '../src/views/agent/console/ConsoleStatusCard.vue',
    '../src/views/agent/console/ConsoleArtifactPane.vue',
    '../src/views/agent/console/ConsoleHome.vue',
    '../src/views/agent/console/VocPane.vue',
    '../src/views/agent/console/console.css',
    '../src/views/agent/console/consoleChat.css',
    '../src/styles/tokens.css',
  ],
  { query: '?raw', import: 'default', eager: true },
) as Record<string, string>

function readSource(name: string): string {
  const value =
    rawSources[`../src/views/agent/console/${name}`] ?? rawSources[`../src/styles/${name}`]
  assert.ok(value !== undefined, `missing source ${name}`)
  return value
}

function makePackage(id: string, extra?: Record<string, unknown>): PackageRecord {
  return {
    id,
    title: `功能包 ${id}`,
    activeVersion: 1,
    versions: [
      {
        manifest: {
          schemaVersion: 1,
          id,
          version: 1,
          title: `功能包 ${id}`,
          inputs: [],
          steps: [],
          blocks: [],
          ...(extra ?? {}),
        } as PackageRecord['versions'][number]['manifest'],
        createdAt: '2026-12-26T00:00:00Z',
        trialRunId: null,
        enabledBefore: true,
        permissions: [],
        added: [],
        removed: [],
        delayed: [],
      },
    ],
  }
}

describe('consoleSpaces: space ownership & mode auto-follow', () => {
  it('maps agents to ops or selection spaces and resolves defaults accurately', () => {
    assert.equal(CONSOLE_SPACES.length, 2)
    assert.equal(spaceForAgent('voc'), 'ops')
    assert.equal(spaceForAgent('category'), 'selection')
    assert.equal(spaceForAgent('product'), 'selection')

    assert.equal(defaultAgentForSpace('ops'), 'voc')
    assert.equal(defaultAgentForSpace('selection'), 'category')
    assert.equal(
      defaultAgentForSpace('selection', [
        { id: 'category', available: false },
        { id: 'product', available: true },
        { id: 'voc', available: true },
      ]),
      'product',
    )
  })

  it('defaults packages without reliable ownership metadata to ops and honors explicit metadata when present', () => {
    const plainPkg = makePackage('inventory-check')
    assert.equal(spaceForPackage(plainPkg), 'ops')
    assert.equal(spaceForPackage(null), 'ops')
    assert.equal(spaceForPackage(undefined), 'ops')

    const explicitSelection = makePackage('niche-scan', { space: 'selection' })
    assert.equal(spaceForPackage(explicitSelection), 'selection')
  })

  it('auto-follows space for agent, package, and internal modes while preserving fallback on overlays', () => {
    assert.equal(resolveSpaceForMode({ mode: 'internal', fallbackSpace: 'selection' }), 'ops')
    assert.equal(resolveSpaceForMode({ mode: 'agent', agent: 'product', fallbackSpace: 'ops' }), 'selection')
    assert.equal(resolveSpaceForMode({ mode: 'agent', agent: 'voc', fallbackSpace: 'selection' }), 'ops')
    assert.equal(
      resolveSpaceForMode({ mode: 'package', packageRecord: makePackage('ops-pkg'), fallbackSpace: 'selection' }),
      'ops',
    )
    assert.equal(resolveSpaceForMode({ mode: 'settings', fallbackSpace: 'selection' }), 'selection')
  })
})

describe('consoleSpaces: session filtering by space', () => {
  it('filters agent and package sessions strictly to the active space', () => {
    const opsPkg = makePackage('ops-pkg')
    const selPkg = makePackage('sel-pkg', { space: 'selection' })
    const packagesById = { 'ops-pkg': opsPkg, 'sel-pkg': selPkg }

    const items = [
      { kind: 'agent' as const, id: '1', agent: 'category' as const },
      { kind: 'agent' as const, id: '2', agent: 'product' as const },
      { kind: 'agent' as const, id: '3', agent: 'voc' as const },
      { kind: 'package' as const, id: '4', packageId: 'ops-pkg' },
      { kind: 'package' as const, id: '5', packageId: 'sel-pkg' },
    ]

    assert.deepEqual(
      filterHistoryBySpace(items, 'ops', packagesById).map((x) => x.id),
      ['3', '4'],
    )
    assert.deepEqual(
      filterHistoryBySpace(items, 'selection', packagesById).map((x) => x.id),
      ['1', '2', '5'],
    )
  })
})

describe('consoleSpaces: status mapping for rail & persistent status cards', () => {
  it('maps real backend session states to both dot and text labels', () => {
    assert.equal(mapSessionRailStatus({ kind: 'agent', agent: 'category', state: 'queued' }).text, '排队中')
    assert.equal(mapSessionRailStatus({ kind: 'agent', agent: 'category', state: 'running' }).text, '运行中')
    assert.equal(mapSessionRailStatus({ kind: 'agent', agent: 'category', state: 'draft' }).text, '待确认')
    assert.equal(mapSessionRailStatus({ kind: 'agent', agent: 'voc', state: 'clarifying' }).text, '待选变体')
    assert.equal(mapSessionRailStatus({ kind: 'agent', agent: 'category', state: 'clarifying' }).text, '待补充')
    assert.equal(mapSessionRailStatus({ kind: 'agent', agent: 'voc', state: 'reported', unread: false }).text, '已完成')
    assert.equal(mapSessionRailStatus({ kind: 'agent', agent: 'voc', state: 'reported', unread: true }).text, '完成 · 未读')
    assert.equal(mapSessionRailStatus({ kind: 'package', state: 'done' }).text, '已完成')
    assert.equal(mapSessionRailStatus({ kind: 'package', state: 'partial' }).text, '部分完成')
    assert.equal(mapSessionRailStatus({ kind: 'package', state: 'failed' }).text, '失败')
    assert.equal(mapSessionRailStatus({ kind: 'package', state: 'stopped' }).text, '已停止')
  })

  it('builds specialty-accurate status cards with warm paid warning only when paid plan exists', () => {
    const paidDraft = buildResearchStatusCard({
      entryLabel: '① 类目市场调研',
      state: 'draft',
      hasPaidPlan: true,
      hasReport: false,
    })
    assert.equal(paidDraft.highlightWarn, true)
    assert.equal(paidDraft.badgeText, '付费前确认')
    assert.equal(paidDraft.stages[0]?.label, '待你确认（付费前）')
    assert.equal(paidDraft.canOpenReport, false)

    const freeDraft = buildResearchStatusCard({
      entryLabel: '② 指定产品调研',
      state: 'draft',
      hasPaidPlan: false,
      hasReport: false,
    })
    assert.equal(freeDraft.highlightWarn, false)
    assert.equal(freeDraft.stages[0]?.label, '待确认')

    const reported = buildResearchStatusCard({
      entryLabel: '① 类目市场调研',
      state: 'reported',
      hasPaidPlan: false,
      hasReport: true,
    })
    assert.equal(reported.canOpenReport, true)
    assert.equal(reported.badgeTone, 'ok')

    const vocRunning = buildVocStatusCard({
      title: '单 ASIN VOC',
      state: 'running',
      hasReport: false,
      done: 12,
      total: 40,
    })
    assert.equal(vocRunning.badgeText, '运行中（12/40）')
    assert.equal(vocRunning.stages.some((s) => s.label.includes('付费')), false)

    const pkgDone = buildPackageStatusCard({
      title: '库龄巡查',
      state: 'done',
      hasReport: true,
      doneSteps: 3,
      totalSteps: 3,
    })
    assert.equal(pkgDone.canOpenReport, true)
    assert.equal(pkgDone.stages.some((s) => s.label.includes('确认')), false)
  })
})

describe('consoleSpaces: core column selection for wide internal data tables', () => {
  it('keeps all columns when column count <= maxCore', () => {
    const cols: InternalQueryColumn[] = [
      { id: 'sku', label: 'SKU' },
      { id: 'site', label: '站点' },
      { id: 'orders', label: '单量' },
    ]
    const sel = selectCoreColumns(cols, 6)
    assert.equal(sel.hasExtra, false)
    assert.equal(sel.coreColumns.length, 3)
    assert.equal(sel.extraColumns.length, 0)
  })

  it('always keeps column 0 sticky, selects 6 core columns in original order, and drops zero columns', () => {
    const cols: InternalQueryColumn[] = [
      { id: 'custom_first', label: '商品编码' },
      { id: 'note_a', label: '备注A' },
      { id: 'site', label: '站点' },
      { id: 'orders_14d', label: '近14天单量' },
      { id: 'note_b', label: '备注B' },
      { id: 'sales_amount', label: '销售额' },
      { id: 'ad_spend', label: '广告花费' },
      { id: 'stock_qty', label: '可售库存' },
      { id: 'warehouse_memo', label: '仓库备注' },
    ]
    const sel = selectCoreColumns(cols, 6)
    assert.equal(sel.hasExtra, true)
    assert.equal(sel.coreColumns.length, 6)
    assert.equal(sel.extraColumns.length, 3)
    assert.equal(sel.coreColumns.length + sel.extraColumns.length, cols.length)
    assert.equal(sel.coreColumns[0]?.id, 'custom_first')
    assert.deepEqual(
      sel.coreColumns.map((c) => c.id),
      ['custom_first', 'site', 'orders_14d', 'sales_amount', 'ad_spend', 'stock_qty'],
    )
    assert.deepEqual(
      sel.extraColumns.map((c) => c.id),
      ['note_a', 'note_b', 'warehouse_memo'],
    )
  })

  it('keeps currency column in core columns for real sales column order without exceeding 6 columns', () => {
    const salesCols: InternalQueryColumn[] = [
      { id: 'sourceAccount', label: '来源账号' },
      { id: 'marketId', label: '站点' },
      { id: 'asin', label: 'ASIN' },
      { id: 'sku', label: 'SKU' },
      { id: 'currency', label: '币种' },
      { id: 'sales', label: '销售额' },
      { id: 'orders', label: '订单数' },
      { id: 'units', label: '件数' },
    ]
    const sel = selectCoreColumns(salesCols, 6)
    assert.equal(sel.coreColumns.length, 6)
    assert.equal(sel.extraColumns.length, 2)
    assert.equal(sel.coreIds.has('sales'), true)
    assert.equal(sel.coreIds.has('currency'), true)
    assert.deepEqual(
      sel.coreColumns.map((c) => c.id),
      ['sourceAccount', 'marketId', 'asin', 'sku', 'currency', 'sales'],
    )
    assert.deepEqual(
      sel.extraColumns.map((c) => c.id),
      ['orders', 'units'],
    )
  })

  it('retains currency/unit even when placed after column 6 and never fabricates missing currency', () => {
    const lateCurrencyCols: InternalQueryColumn[] = [
      { id: 'sourceAccount', label: '来源账号' },
      { id: 'marketId', label: '站点' },
      { id: 'asin', label: 'ASIN' },
      { id: 'sku', label: 'SKU' },
      { id: 'orders', label: '订单数' },
      { id: 'sales', label: '销售额' },
      { id: 'units', label: '件数' },
      { id: 'currency', label: '币种' },
    ]
    const selLate = selectCoreColumns(lateCurrencyCols, 6)
    assert.equal(selLate.coreColumns.length, 6)
    assert.equal(selLate.coreIds.has('sales'), true)
    assert.equal(selLate.coreIds.has('currency'), true)
    assert.equal(selLate.coreIds.has('orders'), false)

    const noCurrencyCols: InternalQueryColumn[] = [
      { id: 'sourceAccount', label: '来源账号' },
      { id: 'marketId', label: '站点' },
      { id: 'asin', label: 'ASIN' },
      { id: 'sku', label: 'SKU' },
      { id: 'orders', label: '订单数' },
      { id: 'sales', label: '销售额' },
      { id: 'units', label: '件数' },
    ]
    const selNone = selectCoreColumns(noCurrencyCols, 6)
    assert.equal(selNone.coreColumns.length, 6)
    assert.equal(selNone.coreColumns.some((c) => c.id === 'currency'), false)
  })
})

describe('consoleSpaces: UI guardrails & theme scoping', () => {
  it('contains no internal codenames (4A, 2A, v27) in visible UI components and keeps color literals in tokens.css only', () => {
    for (const file of [
      'AgentConsoleView.vue',
      'ConsoleLeftRail.vue',
      'ConsoleSpaceBanner.vue',
      'ConsoleStatusCard.vue',
      'ConsoleArtifactPane.vue',
    ]) {
      const src = readSource(file)
      assert.doesNotMatch(src, /\b4A\b|\b2A\b|\bv27\b/i, `${file} must not expose internal codenames`)
    }

    const artifact = readSource('ConsoleArtifactPane.vue')
    assert.match(artifact, /两边口径不同，未合并/)
    assert.match(artifact, /展开更多列/)
    assert.match(artifact, /一键放大/)
    assert.match(artifact, /部分结果/)
    assert.match(artifact, /chip-ok/)
    assert.match(artifact, /showMoreInternalCols/)
    assert.match(artifact, /showMoreJijiaCols/)

    const home = readSource('ConsoleHome.vue')
    assert.match(home, /draftBySpace/)
    assert.match(home, /update:draft-text/)
    assert.match(home, /update:voc-market/)
    assert.match(home, /update:package-inputs/)

    const consoleView = readSource('AgentConsoleView.vue')
    assert.match(consoleView, /homeDraftBySpace/)
    assert.match(consoleView, /homeVocMarket/)
    assert.match(consoleView, /homePkgInputsByKey/)

    const css = readSource('console.css')
    assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b|rgba?\(/)
    assert.match(css, /position:\s*sticky;\s*left:\s*0/)
    assert.match(css, /\.agent-console\s+\.ra-page\s*\{/)
    assert.match(css, /\.left-rail\.is-collapsed[\s\S]*width:\s*0;[\s\S]*visibility:\s*hidden;[\s\S]*pointer-events:\s*none;/)
    assert.match(css, /@media\s*\(max-width:\s*960px\)[\s\S]*\.left-rail\.is-collapsed[\s\S]*transform:\s*translateX\(-100%\)/)

    const tokens = readSource('tokens.css')
    assert.match(tokens, /--ac-bg-app:\s*#f9f9f8/)
    assert.match(tokens, /--ac-accent:\s*#0957cb/)
    assert.match(tokens, /--ac-bg-app:\s*#0c0c0f/)

    // New local chat token sheet guardrails (tokens in tokens.css, utilities in consoleChat.css)
    assert.match(tokens, /\[data-console-chat\]\s*\{/)
    assert.match(tokens, /:root\[data-theme='dark'\]\s+\[data-console-chat\]\s*\{/)
    assert.match(tokens, /:root\[data-theme='hc'\]\s+\[data-console-chat\]\s*\{/)

    const chatCss = readSource('consoleChat.css')
    assert.match(chatCss, /\[data-console-chat\]\s*\{/)
    assert.doesNotMatch(chatCss, /#[0-9a-fA-F]{3,8}\b|rgba?\(/, 'consoleChat.css must not contain color literals')
    assert.doesNotMatch(chatCss, /(^|\n)\s*:root\s*\{/, 'consoleChat.css must not declare global :root')
    assert.doesNotMatch(chatCss, /--yfn-[a-z0-9-]+\s*:/, 'consoleChat.css must not override --yfn-* tokens')
    assert.match(chatCss, /NoriLess（MIT License）/)
    assert.doesNotMatch(chatCss, /kettu/i, 'consoleChat.css must not mention Kettu')

    for (const file of ['ConsoleLeftRail.vue', 'ConsoleHome.vue', 'VocPane.vue']) {
      const src = readSource(file)
      assert.doesNotMatch(src, /noriless|kettu/i, `${file} must not expose reference names`)
    }
  })

  it('switches spaces directly via three-segment tabs in ConsoleLeftRail and keeps reserved tab disabled', async () => {
    interface SimpleNode {
      tag: string
      props: Record<string, unknown>
      children: SimpleNode[]
      parent: SimpleNode | null
      text: string
      value: string
      addEventListener: () => void
      removeEventListener: () => void
    }
    const make = (tag: string, text = ''): SimpleNode => ({
      tag,
      props: {},
      children: [],
      parent: null,
      text,
      value: '',
      addEventListener: () => {},
      removeEventListener: () => {},
    })
    const host = createRenderer<SimpleNode, SimpleNode>({
      createElement: (tag) => make(tag),
      createText: (text) => make('#text', text),
      createComment: (text) => make('#comment', text),
      setText: (node, text) => { node.text = text },
      setElementText: (node, text) => { node.text = text },
      setScopeId: () => {},
      patchProp: (node, key, _old, value) => { node.props[key] = value },
      parentNode: (node) => node.parent,
      nextSibling: (node) => node.parent?.children[node.parent.children.indexOf(node) + 1] ?? null,
      insert: (node, parent, anchor) => {
        if (node.parent) node.parent.children.splice(node.parent.children.indexOf(node), 1)
        node.parent = parent
        const at = anchor ? parent.children.indexOf(anchor) : -1
        parent.children.splice(at < 0 ? parent.children.length : at, 0, node)
      },
      insertStaticContent: (content, parent, anchor) => {
        const node = make('#static', content)
        node.parent = parent
        const at = anchor ? parent.children.indexOf(anchor) : -1
        parent.children.splice(at < 0 ? parent.children.length : at, 0, node)
        return [node, node]
      },
      remove: (node) => {
        if (node.parent) node.parent.children.splice(node.parent.children.indexOf(node), 1)
        node.parent = null
      },
    })
    const all = (node: SimpleNode): SimpleNode[] => [node, ...node.children.flatMap(all)]
    const textOf = (node: SimpleNode): string =>
      node.tag === '#comment' ? '' : `${node.text}${node.children.map(textOf).join('')}`

    const prevDocument = globalThis.document
    ;(globalThis as unknown as { document: unknown }).document = {
      addEventListener: () => {},
      removeEventListener: () => {},
    }

    try {
      const selected: ConsoleSpaceId[] = []
      const root = make('root')
      const app = host.createApp(
        defineComponent({
          setup() {
            return () =>
              h(ConsoleLeftRail, {
                activeSpace: 'selection',
                agents: [
                  { id: 'category', available: true },
                  { id: 'product', available: true },
                  { id: 'voc', available: true },
                ],
                activeAgent: 'category',
                activeSessionId: null,
                inHome: true,
                inSettings: false,
                collapsed: false,
                sessionsByAgent: { category: [], product: [], voc: [] },
                resolveMark: () => null,
                onSelectSpace: (sp: ConsoleSpaceId) => selected.push(sp),
              })
          },
        }),
      )
      app.mount(root)
      try {
        const spaceGroup = all(root).find((n) => n.props['aria-label'] === '选择岗位空间')
        assert.ok(spaceGroup, 'space tab group must exist')
        const tabs = all(spaceGroup).filter((n) => n.tag === 'button')
        assert.equal(tabs.length, 3, 'should render three space tabs')

        const opsTab = tabs.find((b) => textOf(b).includes('运营空间'))
        const selTab = tabs.find((b) => textOf(b).includes('产品开发·选品'))
        const reservedTab = tabs.find((b) => textOf(b).includes('综合·二期'))
        assert.ok(opsTab && selTab && reservedTab)
        assert.deepEqual(
          tabs.map((b) => textOf(b).trim()),
          ['产品开发·选品', '运营空间', '综合·二期'],
        )

        assert.equal(selTab.props['aria-pressed'], 'true')
        assert.equal(opsTab.props['aria-pressed'], 'false')
        assert.equal(reservedTab.props.disabled, '' )
        assert.equal(reservedTab.props['aria-disabled'], 'true')
        assert.equal(reservedTab.props.onClick, undefined)

        ;(opsTab.props.onClick as () => void)()
        ;(selTab.props.onClick as () => void)()
        assert.deepEqual(selected, ['ops', 'selection'])

        const consoleView = readSource('AgentConsoleView.vue')
        assert.match(consoleView, /@select-space=/)
      } finally {
        app.unmount()
      }
    } finally {
      ;(globalThis as unknown as { document: unknown }).document = prevDocument
    }
  })

  it('preserves per-space home drafts, VOC market, and package inputs across ConsoleHome unmount and remount', async () => {
    interface HostNode {
      tag: string
      props: Record<string, unknown>
      children: HostNode[]
      parent: HostNode | null
      text: string
      value: string
      selected: boolean
      selectedIndex: number
      readonly options: HostNode[]
      listeners: Record<string, Array<(e: unknown) => void>>
      addEventListener: (type: string, fn: (e: unknown) => void) => void
      removeEventListener: (type: string, fn: (e: unknown) => void) => void
      dispatch: (type: string, value: string) => void
    }
    const make = (tag: string, text = ''): HostNode => {
      let selIdx = -1
      const node: HostNode = {
        tag,
        props: {},
        children: [],
        parent: null,
        text,
        value: '',
        selected: false,
        get selectedIndex() {
          return selIdx
        },
        set selectedIndex(i: number) {
          selIdx = i
          const opts = this.options
          opts.forEach((opt, idx) => {
            opt.selected = idx === i
          })
          this.value = opts[i]?.value ?? ''
        },
        get options() {
          return this.children.filter((c) => c.tag === 'option')
        },
        listeners: {},
        addEventListener(type, fn) {
          ;(this.listeners[type] ??= []).push(fn)
        },
        removeEventListener(type, fn) {
          const list = this.listeners[type]
          if (!list) return
          const idx = list.indexOf(fn)
          if (idx >= 0) list.splice(idx, 1)
        },
        dispatch(type, val) {
          this.value = val
          if (this.tag === 'select') {
            const idx = this.options.findIndex((o) => o.value === val)
            if (idx >= 0) this.selectedIndex = idx
          }
          const event = { target: this }
          const propKey = `on${type[0]!.toUpperCase()}${type.slice(1)}`
          const propFn = this.props[propKey]
          if (typeof propFn === 'function') (propFn as (e: unknown) => void)(event)
          for (const fn of [...(this.listeners[type] ?? [])]) fn(event)
        },
      }
      return node
    }
    const host = createRenderer<HostNode, HostNode>({
      createElement: (tag) => make(tag),
      createText: (text) => make('#text', text),
      createComment: (text) => make('#comment', text),
      setText: (node, text) => { node.text = text },
      setElementText: (node, text) => { node.text = text },
      setScopeId: () => {},
      patchProp: (node, key, _old, value) => {
        node.props[key] = value
        if (key === 'value' && value !== undefined && value !== null) {
          node.value = String(value)
        }
      },
      parentNode: (node) => node.parent,
      nextSibling: (node) => node.parent?.children[node.parent.children.indexOf(node) + 1] ?? null,
      insert: (node, parent, anchor) => {
        if (node.parent) node.parent.children.splice(node.parent.children.indexOf(node), 1)
        node.parent = parent
        const at = anchor ? parent.children.indexOf(anchor) : -1
        parent.children.splice(at < 0 ? parent.children.length : at, 0, node)
      },
      insertStaticContent: (content, parent, anchor) => {
        const node = make('#static', content)
        node.parent = parent
        const at = anchor ? parent.children.indexOf(anchor) : -1
        parent.children.splice(at < 0 ? parent.children.length : at, 0, node)
        return [node, node]
      },
      remove: (node) => {
        if (node.parent) node.parent.children.splice(node.parent.children.indexOf(node), 1)
        node.parent = null
      },
    })
    const all = (node: HostNode): HostNode[] => [node, ...node.children.flatMap(all)]

    const prevDocument = globalThis.document
    ;(globalThis as unknown as { document: unknown }).document = {
      addEventListener: () => {},
      removeEventListener: () => {},
    }

    try {
      const pkg = makePackage('ops-aging')
      pkg.versions[0]!.manifest.inputs = [
        { id: 'shop', label: '店铺', type: 'string', default: 'all' },
      ]

      const showHome = ref(true)
      const activeSpace = ref<ConsoleSpaceId>('ops')
      const selectedAgent = ref<'category' | 'product' | 'voc'>('voc')
      const selectedPackageId = ref<string | null>(null)
      const homeDraftBySpace = ref<Record<ConsoleSpaceId, string>>({ ops: '', selection: '' })
      const homeVocMarket = ref('DE')
      const homePkgInputsByKey = ref<Record<string, Record<string, PackageScalar | ''>>>({})

      const Host = defineComponent({
        setup() {
          return () =>
            showHome.value
              ? h(ConsoleHome, {
                  activeSpace: activeSpace.value,
                  agents: [
                    { id: 'category', available: true },
                    { id: 'product', available: true },
                    { id: 'voc', available: true },
                  ],
                  selectedAgent: selectedAgent.value,
                  models: [],
                  effectiveRun: null,
                  runOverride: null,
                  activePackages: [pkg],
                  selectedPackageId: selectedPackageId.value,
                  draftText: homeDraftBySpace.value[activeSpace.value],
                  vocMarket: homeVocMarket.value,
                  packageInputsByKey: homePkgInputsByKey.value,
                  'onUpdate:draftText': (v: string) => {
                    homeDraftBySpace.value = { ...homeDraftBySpace.value, [activeSpace.value]: v }
                  },
                  'onUpdate:vocMarket': (v: string) => {
                    homeVocMarket.value = v
                  },
                  'onUpdate:packageInputs': (k: string, vals: Record<string, PackageScalar | ''>) => {
                    homePkgInputsByKey.value = { ...homePkgInputsByKey.value, [k]: { ...vals } }
                  },
                })
              : h('div', { class: 'other-pane' }, 'other')
        },
      })

      const root = make('root')
      const app = host.createApp(Host)
      app.mount(root)
      try {
        // 1. Type in ops home & change VOC market
        const ta1 = all(root).find((n) => n.tag === 'textarea')
        assert.ok(ta1)
        ta1.dispatch('input', 'B000OPS123')
        const sel1 = all(root).find((n) => n.tag === 'select' && String(n.props.class ?? '').includes('home-market-select'))
        assert.ok(sel1)
        sel1.dispatch('change', 'UK')
        await nextTick()
        assert.equal(homeDraftBySpace.value.ops, 'B000OPS123')
        assert.equal(homeVocMarket.value, 'UK')

        // 2. Edit package input in ops home
        selectedPackageId.value = pkg.id
        await nextTick()
        const pkgInput = all(root).find((n) => n.tag === 'input' && n.props.id === 'home-pkg-shop')
        assert.ok(pkgInput)
        pkgInput.dispatch('input', 'AZ01')
        await nextTick()
        assert.equal(homePkgInputsByKey.value['ops-aging@1']?.shop, 'AZ01')

        // 3. Unmount ConsoleHome (simulating switching to selection space session or settings)
        showHome.value = false
        await nextTick()
        assert.equal(all(root).find((n) => n.tag === 'textarea'), undefined)

        // 4. Remount in selection space -> must NOT inherit ops draft
        activeSpace.value = 'selection'
        selectedAgent.value = 'category'
        selectedPackageId.value = null
        showHome.value = true
        await nextTick()
        const taSel = all(root).find((n) => n.tag === 'textarea')
        assert.ok(taSel)
        assert.equal(taSel.value, '')
        taSel.dispatch('input', 'UK Garden Hoses')
        await nextTick()
        assert.equal(homeDraftBySpace.value.selection, 'UK Garden Hoses')
        assert.equal(homeDraftBySpace.value.ops, 'B000OPS123')

        // 5. Unmount again, then return to ops home -> ops draft, VOC market & package input all restored!
        showHome.value = false
        await nextTick()
        activeSpace.value = 'ops'
        selectedAgent.value = 'voc'
        showHome.value = true
        await nextTick()
        const taOpsBack = all(root).find((n) => n.tag === 'textarea')
        const selOpsBack = all(root).find((n) => n.tag === 'select' && String(n.props.class ?? '').includes('home-market-select'))
        assert.equal(taOpsBack?.value, 'B000OPS123')
        assert.equal(selOpsBack?.options.find((o) => o.selected)?.value, 'UK')

        selectedPackageId.value = pkg.id
        await nextTick()
        const pkgInputBack = all(root).find((n) => n.tag === 'input' && n.props.id === 'home-pkg-shop')
        assert.equal(pkgInputBack?.value, 'AZ01')
      } finally {
        app.unmount()
      }
    } finally {
      ;(globalThis as unknown as { document: unknown }).document = prevDocument
    }
  })
})
