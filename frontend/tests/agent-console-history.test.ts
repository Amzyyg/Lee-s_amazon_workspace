import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createRenderer, defineComponent, h, nextTick, ref } from 'vue'
import ConsoleLeftRail from '../src/views/agent/console/ConsoleLeftRail.vue'
import {
  buildHistoryGroups,
  classifyHistoryGroup,
  filterHistoryByQuery,
  filterHistoryByTitle,
  formatHistoryUpdatedAt,
  parseHistoryTimestamp,
  type UnifiedHistoryItem,
} from '../src/views/agent/console/consoleHistory'

describe('consoleHistory pure Shanghai-date grouping and title search', () => {
  // 2026-12-25 00:10:00 Asia/Shanghai === 2026-12-24 16:10:00 UTC
  const NOW_SHANGHAI = Date.parse('2026-12-25T00:10:00+08:00')

  it('respects Asia/Shanghai day boundaries across UTC midnight', () => {
    // 2026-12-24 16:00:00 UTC is 2026-12-25 00:00:00 Shanghai -> today
    assert.equal(classifyHistoryGroup('2026-12-24T16:00:00Z', NOW_SHANGHAI), 'today')
    // 2026-12-24 15:59:59 UTC is 2026-12-24 23:59:59 Shanghai -> recent7 (yesterday)
    assert.equal(classifyHistoryGroup('2026-12-24T15:59:59Z', NOW_SHANGHAI), 'recent7')
    // 6 calendar days prior (Dec 19 00:00 Shanghai) -> still within recent 7 days
    assert.equal(classifyHistoryGroup('2026-12-19T00:00:00+08:00', NOW_SHANGHAI), 'recent7')
    // 7 calendar days prior (Dec 18 23:59:59 Shanghai) -> earlier
    assert.equal(classifyHistoryGroup('2026-12-18T23:59:59+08:00', NOW_SHANGHAI), 'earlier')
  })

  it('routes unknown, empty, or invalid timestamps to earlier', () => {
    assert.equal(parseHistoryTimestamp(undefined), null)
    assert.equal(parseHistoryTimestamp(null), null)
    assert.equal(parseHistoryTimestamp(''), null)
    assert.equal(parseHistoryTimestamp('not-a-date'), null)
    assert.equal(parseHistoryTimestamp(Number.NaN), null)
    assert.equal(parseHistoryTimestamp(0), null)

    assert.equal(classifyHistoryGroup(undefined, NOW_SHANGHAI), 'earlier')
    assert.equal(classifyHistoryGroup('', NOW_SHANGHAI), 'earlier')
    assert.equal(classifyHistoryGroup('invalid', NOW_SHANGHAI), 'earlier')
  })

  it('parses both millisecond and second numeric timestamps', () => {
    const ms = Date.parse('2026-12-25T00:05:00+08:00')
    const sec = Math.floor(ms / 1000)
    assert.equal(parseHistoryTimestamp(ms), ms)
    assert.equal(parseHistoryTimestamp(sec), sec * 1000)
    assert.equal(parseHistoryTimestamp(String(ms)), ms)
    assert.equal(classifyHistoryGroup(sec, NOW_SHANGHAI), 'today')
  })

  it('merges all agents, sorts newest first, puts unknown times last, and handles empty search', () => {
    const items: UnifiedHistoryItem[] = [
      { agent: 'voc', id: 'v-old', title: 'B0OLD · DE', state: 'reported', updatedAt: '2026-12-10T10:00:00+08:00' },
      { agent: 'category', id: 'c-unk', title: '未知时间记录', state: 'draft', updatedAt: undefined },
      { agent: 'product', id: 'p-rec', title: '英国站伸缩水管', state: 'reported', updatedAt: '2026-12-22T09:00:00+08:00' },
      { agent: 'category', id: 'c-t1', title: 'Garden Hoses 早些时候', state: 'running', updatedAt: '2026-12-25T00:01:00+08:00' },
      { agent: 'voc', id: 'v-t2', title: 'B0NEW · DE', state: 'reported', updatedAt: '2026-12-25T00:08:00+08:00' },
    ]

    const groups = buildHistoryGroups(items, '   ', NOW_SHANGHAI)
    assert.deepEqual(
      groups.map((g) => ({ label: g.label, ids: g.items.map((x) => x.id) })),
      [
        { label: '今天', ids: ['v-t2', 'c-t1'] },
        { label: '近7天', ids: ['p-rec'] },
        { label: '更早', ids: ['v-old', 'c-unk'] },
      ],
    )
  })

  it('filters case-insensitively by title only and omits empty groups', () => {
    const items: UnifiedHistoryItem[] = [
      { agent: 'category', id: '1', title: 'UK Garden Hoses', state: 'reported', updatedAt: '2026-12-25T00:05:00+08:00' },
      { agent: 'product', id: '2', title: '伸缩水管', state: 'reported', updatedAt: '2026-12-22T00:05:00+08:00' },
      { agent: 'voc', id: '3', title: 'garden mat VOC', state: 'reported', updatedAt: '2026-12-10T00:05:00+08:00' },
    ]

    assert.deepEqual(
      filterHistoryByTitle(items, '').map((x) => x.id),
      ['1', '2', '3'],
    )

    const matched = buildHistoryGroups(items, '  GARDEN ', NOW_SHANGHAI)
    assert.deepEqual(
      matched.map((g) => ({ label: g.label, ids: g.items.map((x) => x.id) })),
      [
        { label: '今天', ids: ['1'] },
        { label: '更早', ids: ['3'] },
      ],
    )

    assert.deepEqual(buildHistoryGroups(items, 'nonexistent', NOW_SHANGHAI), [])
  })

  it('formats real updatedAt in Asia/Shanghai and returns 未知 for missing or invalid values', () => {
    const now = Date.parse('2026-12-30T14:30:00+08:00')
    assert.equal(formatHistoryUpdatedAt(undefined, now), '未知')
    assert.equal(formatHistoryUpdatedAt('', now), '未知')
    assert.equal(formatHistoryUpdatedAt('bad-date', now), '未知')
    assert.equal(formatHistoryUpdatedAt('2026-12-30T14:29:40+08:00', now), '刚刚')
    assert.equal(formatHistoryUpdatedAt('2026-12-30T14:12:00+08:00', now), '18 分钟前')
    assert.equal(formatHistoryUpdatedAt('2026-12-30T09:05:00+08:00', now), '09:05')
    assert.equal(formatHistoryUpdatedAt('2026-12-29T23:50:00+08:00', now), '昨天')
    assert.equal(formatHistoryUpdatedAt('2026-12-18T10:00:00+08:00', now), '12-18')
    assert.equal(formatHistoryUpdatedAt('2025-11-03T10:00:00+08:00', now), '2025-11-03')
  })

  it('matches both title and modeLabel in filterHistoryByQuery while keeping filterHistoryByTitle title-only', () => {
    const items = [
      { title: '户外防风露营灯', modeLabel: '指定产品调研' },
      { title: 'B0DEMO1001', modeLabel: '单 ASIN VOC' },
    ]
    assert.equal(filterHistoryByTitle(items, 'voc').length, 0)
    assert.equal(filterHistoryByQuery(items, 'voc').length, 1)
    assert.equal(filterHistoryByQuery(items, '指定产品').length, 1)
  })
})

describe('ConsoleLeftRail cross-space search modal (Ctrl/⌘+K)', () => {
  it('filters both spaces, distinguishes identical IDs across kinds/agents, shows 未知 for missing time, handles empty results, and restores focus safely', async () => {
    interface HostNode {
      tag: string
      props: Record<string, unknown>
      children: HostNode[]
      parent: HostNode | null
      text: string
      value: string
      isConnected: boolean
      focused: number
      focus: () => void
      blur: () => void
      contains: (other: unknown) => boolean
      listeners: Record<string, Array<(e: unknown) => void>>
      addEventListener: (type: string, fn: (e: unknown) => void) => void
      removeEventListener: (type: string, fn: (e: unknown) => void) => void
      dispatchInput: (val: string) => void
    }
    let activeEl: HostNode | null = null
    const make = (tag: string, text = ''): HostNode => {
      const node: HostNode = {
        tag,
        props: {},
        children: [],
        parent: null,
        text,
        value: '',
        isConnected: true,
        focused: 0,
        focus() {
          this.focused += 1
          activeEl = this
        },
        blur() {
          if (activeEl === this) activeEl = null
        },
        contains(other: unknown) {
          if (other === this) return true
          return this.children.some((c) => c.contains(other))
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
        dispatchInput(val: string) {
          this.value = val
          const event = { target: this }
          const propFn = this.props.onInput
          if (typeof propFn === 'function') (propFn as (e: unknown) => void)(event)
          for (const fn of [...(this.listeners.input ?? [])]) fn(event)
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
        for (const n of all(node)) n.isConnected = false
      },
    })
    const all = (node: HostNode): HostNode[] => [node, ...node.children.flatMap(all)]
    const textOf = (node: HostNode): string =>
      `${node.text}${node.children.map(textOf).join('')}`

    type ListenerEntry = { fn: (e: unknown) => void; capture: boolean }
    const docListeners: Record<string, ListenerEntry[]> = {}
    const normalizeCapture = (opt: unknown): boolean =>
      typeof opt === 'boolean' ? opt : Boolean((opt as { capture?: boolean } | undefined)?.capture)
    const prevDocument = globalThis.document
    ;(globalThis as unknown as { document: unknown }).document = {
      get activeElement() {
        return activeEl
      },
      addEventListener: (type: string, fn: (e: unknown) => void, opt?: unknown) => {
        const capture = normalizeCapture(opt)
        const list = (docListeners[type] ??= [])
        if (!list.some((x) => x.fn === fn && x.capture === capture)) {
          list.push({ fn, capture })
        }
      },
      removeEventListener: (type: string, fn: (e: unknown) => void, opt?: unknown) => {
        const capture = normalizeCapture(opt)
        const list = docListeners[type]
        if (!list) return
        const idx = list.findIndex((x) => x.fn === fn && x.capture === capture)
        if (idx >= 0) list.splice(idx, 1)
      },
    }

    const fireKey = (init: Partial<KeyboardEvent>) => {
      let stopped = false
      let immediateStopped = false
      const evt = {
        key: '',
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        isComposing: false,
        keyCode: 0,
        preventDefault: () => {},
        stopPropagation: () => { stopped = true },
        stopImmediatePropagation: () => { stopped = true; immediateStopped = true },
        ...init,
      }
      const entries = [...(docListeners.keydown ?? [])]
      for (const entry of entries.filter((x) => x.capture)) {
        if (immediateStopped) break
        entry.fn(evt)
      }
      if (!stopped) {
        for (const entry of entries.filter((x) => !x.capture)) {
          if (immediateStopped) break
          entry.fn(evt)
        }
      }
    }

    try {
      const collapsed = ref(false)
      const selectedSessions: Array<{ agent: string; id: string }> = []
      const selectedPkgRuns: string[] = []
      const selectedSpaces: string[] = []

      // Register another document keydown listener BEFORE ConsoleLeftRail mounts
      let beforeListenerEsc = 0
      const onBeforeEsc = (e: unknown) => {
        if ((e as KeyboardEvent).key === 'Escape') beforeListenerEsc += 1
      }
      document.addEventListener('keydown', onBeforeEsc)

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
                collapsed: collapsed.value,
                sessionsByAgent: {
                  category: [
                    { id: 'same-1', title: '收纳篮调研', state: 'running', updatedAt: undefined },
                  ],
                  product: [],
                  voc: [
                    { id: 'same-1', title: 'B0DEMO1001 · 德国站', state: 'reported', updatedAt: '2026-12-25T10:00:00+08:00' },
                  ],
                },
                packageRuns: [
                  {
                    id: 'same-1',
                    packageId: 'pkg-ret',
                    version: 1,
                    mode: 'run',
                    title: '退货原因周报',
                    state: 'done',
                    updatedAt: '2026-12-24T10:00:00+08:00',
                  },
                ],
                packageTitlesById: { 'pkg-ret': '退货原因周报' },
                resolveMark: () => null,
                onSelectSpace: (sp: string) => selectedSpaces.push(sp),
                onSelectSession: (agent: string, id: string) => selectedSessions.push({ agent, id }),
                onSelectPackageRun: (runId: string) => selectedPkgRuns.push(runId),
              })
          },
        }),
      )
      app.mount(root)
      // Register another document keydown listener AFTER ConsoleLeftRail mounts
      let afterListenerEsc = 0
      const onAfterEsc = (e: unknown) => {
        if ((e as KeyboardEvent).key === 'Escape') afterListenerEsc += 1
      }
      document.addEventListener('keydown', onAfterEsc)

      try {
        // Modal closed: Esc propagates normally to both pre- and post-registered document listeners
        fireKey({ key: 'Escape' })
        await nextTick()
        assert.equal(beforeListenerEsc, 1, 'pre-registered listener should receive Esc when modal is closed')
        assert.equal(afterListenerEsc, 1, 'post-registered listener should receive Esc when modal is closed')

        const triggerBtn = all(root).find((n) => n.props['aria-label'] === '打开全空间搜索历史记录')
        assert.ok(triggerBtn)
        triggerBtn.focus()

        // Open with Ctrl+K
        fireKey({ ctrlKey: true, key: 'k' })
        await nextTick()

        const dialog = all(root).find((n) => n.props.role === 'dialog')
        assert.ok(dialog, 'Ctrl+K should open search dialog')
        const rows = all(dialog).filter((n) => n.tag === 'button' && String(n.props.class ?? '').includes('crail-modal-row'))
        assert.equal(rows.length, 3, 'should list items across both spaces even when IDs collide')
        assert.ok(textOf(rows.find((r) => textOf(r).includes('收纳篮调研'))!).includes('未知'))

        // Filter to empty
        const input = all(dialog).find((n) => n.tag === 'input')
        assert.ok(input)
        input.dispatchInput('不存在的词')
        await nextTick()
        assert.ok(textOf(dialog).includes('没有匹配的记录'))

        // Filter by modeLabel across spaces and select VOC item
        input.dispatchInput('VOC')
        await nextTick()
        const vocRows = all(dialog).filter((n) => n.tag === 'button' && String(n.props.class ?? '').includes('crail-modal-row'))
        assert.equal(vocRows.length, 1)
        ;(vocRows[0]!.props.onClick as () => void)()
        await nextTick()
        assert.deepEqual(selectedSessions, [{ agent: 'voc', id: 'same-1' }])
        assert.deepEqual(selectedSpaces, [], 'opening cross-space item must not emit select-space')

        // Open again, select package run with same id 'same-1'
        fireKey({ metaKey: true, key: 'K' })
        await nextTick()
        const dialog2 = all(root).find((n) => n.props.role === 'dialog')!
        const pkgRow = all(dialog2).find((n) => n.tag === 'button' && textOf(n).includes('退货原因周报'))
        assert.ok(pkgRow)
        ;(pkgRow.props.onClick as () => void)()
        await nextTick()
        assert.deepEqual(selectedPkgRuns, ['same-1'])

        // Open while expanded, close with Esc -> focus returns to trigger, and neither external listener receives Esc
        const beforeFocus = triggerBtn.focused
        fireKey({ ctrlKey: true, key: 'k' })
        await nextTick()
        fireKey({ key: 'Escape' })
        await nextTick()
        assert.equal(all(root).find((n) => n.props.role === 'dialog'), undefined)
        assert.ok(triggerBtn.focused > beforeFocus, 'Esc should restore focus to visible trigger')
        assert.equal(beforeListenerEsc, 1, 'pre-registered listener must NOT receive Esc while search modal is open')
        assert.equal(afterListenerEsc, 1, 'post-registered listener must NOT receive Esc while search modal is open')

        // After modal is closed, Esc reaches both external listeners again
        fireKey({ key: 'Escape' })
        await nextTick()
        assert.equal(beforeListenerEsc, 2)
        assert.equal(afterListenerEsc, 2)

        // Open while collapsed, close with Esc -> must NOT focus hidden rail trigger
        collapsed.value = true
        await nextTick()
        const beforeCollapsedFocus = triggerBtn.focused
        fireKey({ ctrlKey: true, key: 'k' })
        await nextTick()
        assert.ok(all(root).find((n) => n.props.role === 'dialog'))
        fireKey({ key: 'Escape' })
        await nextTick()
        assert.equal(triggerBtn.focused, beforeCollapsedFocus, 'must not focus inside collapsed rail')
      } finally {
        app.unmount()
        document.removeEventListener('keydown', onBeforeEsc)
        document.removeEventListener('keydown', onAfterEsc)
        assert.equal((docListeners.keydown ?? []).length, 0, 'unmount must remove capture keydown listener cleanly')
      }
    } finally {
      ;(globalThis as unknown as { document: unknown }).document = prevDocument
    }
  })
})
