// Shared frontend performance changes (offline, DOM-free; same custom-renderer technique as anomalies-page.test.ts).
//  1) Element Plus explicit registration: every <el-*> tag / directive / service used under src/ is registered, nothing
//     unused is, no runtime import of the whole `element-plus` barrel remains, and the zh-CN default locale is installed
//     app-wide (also bound to the ElMessageBox service context).
//  2) CopyButton: the manual-copy dialog is not instantiated until a copy fails; then it shows the exact original text and
//     closes; useCopy releases its timer when its scope is disposed.
//  3) EChart: lazy engine + near-viewport init, shared engine load, update/resize coalescing in one animation frame,
//     unchanged-size ignore, pick mapping, unmount before / after the async engine resolves, retry after a failed load.
//  4) The real lazy engine registers line + bar + grid + legend + tooltip + aria (rendered through ECharts' SSR mode).
// It does not prove painting, real scrolling or the browser's IntersectionObserver; the parent verifies those in a browser.
// SYNTHETIC values only.
import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { createRenderer, defineComponent, effectScope, h, inject, nextTick, shallowRef, toRaw, type Component, type VNode } from 'vue'
import { configProviderContextKey, useGlobalConfig } from 'element-plus/es/components/config-provider/index'
import CopyButton from '../src/components/value/CopyButton.vue'
import EChart from '../src/components/metrics/EChart.vue'
import { loadChartEngine, setChartEngineLoader, type ChartEngine, type ChartInstance } from '../src/components/metrics/chartEngine'
import type { ChartPick, TrendChartOption } from '../src/components/metrics/chartTypes'
import { useCopy } from '../src/composables/useCopy'
import { t } from '../src/i18n'
import {
  ELEMENT_COMPONENTS,
  ELEMENT_SERVICES,
  LOCAL_ELEMENT_COMPONENTS,
  installElementPlus,
  loadMessageBox,
  registerLocalElementPlus,
} from '../src/plugins/elementPlus'

// ---------------------------------------------------------------- DOM-free client host
interface HostNode {
  tag: string
  props: Record<string, unknown>
  children: HostNode[]
  text: string
  parent: HostNode | null
  clientWidth: number
  clientHeight: number
  addEventListener: () => void
  getRootNode: () => { activeElement: null }
}

const newNode = (tag: string, text = ''): HostNode => ({
  tag,
  props: {},
  children: [],
  text,
  parent: null,
  clientWidth: 0,
  clientHeight: 0,
  addEventListener: () => {},
  getRootNode: () => ({ activeElement: null }),
})

const host = createRenderer<HostNode, HostNode>({
  patchProp: (el, key, _prev, next) => {
    el.props[key] = next
  },
  insert: (child, parent, anchor) => {
    child.parent = parent
    const at = anchor ? parent.children.indexOf(anchor) : -1
    if (at >= 0) parent.children.splice(at, 0, child)
    else parent.children.push(child)
  },
  remove: (child) => {
    const siblings = child.parent?.children
    if (siblings) siblings.splice(siblings.indexOf(child), 1)
    child.parent = null
  },
  createElement: (tag) => newNode(tag),
  createText: (text) => newNode('#text', text),
  createComment: (text) => newNode('#comment', text),
  setText: (node, text) => {
    node.text = text
  },
  setElementText: (el, text) => {
    el.children = []
    el.text = text
  },
  parentNode: (node) => node.parent,
  nextSibling: (node) => node.parent?.children[node.parent.children.indexOf(node) + 1] ?? null,
})

const textOf = (node: HostNode): string => node.text + node.children.map(textOf).join('')

function findAll(node: HostNode, predicate: (n: HostNode) => boolean, out: HostNode[] = []): HostNode[] {
  if (predicate(node)) out.push(node)
  for (const child of node.children) findAll(child, predicate, out)
  return out
}

const hasClass = (node: HostNode, name: string): boolean => String(node.props.class ?? '').split(/\s+/).includes(name)

/** Reads a component attribute whatever its casing in the compiled template (`model-value` / `modelValue`). */
const attr = (node: HostNode, kebab: string): unknown => {
  const camel = kebab.replace(/-([a-z])/g, (_m, c: string) => c.toUpperCase())
  return kebab in node.props ? node.props[kebab] : node.props[camel]
}

const flush = async (): Promise<void> => {
  for (let i = 0; i < 6; i += 1) {
    await Promise.resolve()
    await nextTick()
  }
}

/** Element Plus is not registered in this host; the pieces CopyButton renders become plain recording elements. */
function recordingStub(tag: string, onSetup?: () => void) {
  return defineComponent({
    inheritAttrs: false,
    setup(_props, { slots, attrs }) {
      onSetup?.()
      return () => h(tag, { ...attrs }, slots.default?.() as VNode[] | undefined)
    },
  })
}

const runtimeErrors: unknown[] = []
afterEach(() => {
  assert.deepEqual(runtimeErrors.splice(0), [], 'no Vue runtime error may be swallowed')
})

// ================================================================ 1) Element Plus registration
const sources = import.meta.glob(['../src/**/*.vue', '../src/**/*.ts', '../src/styles/base.css', '../src/styles/foundation.css'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>
// The registration module documents the unsupported services in comments; everything else is application code.
const appSources = Object.entries(sources).filter(([path]) => !path.startsWith('../src/plugins/'))

const pascal = (kebab: string): string => kebab.split('-').map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join('')

function usedTagsByFile(): Map<string, Set<string>> {
  const byFile = new Map<string, Set<string>>()
  for (const [path, text] of appSources) {
    if (!path.endsWith('.vue')) continue
    const tags = new Set<string>()
    for (const match of text.matchAll(/<(el-[a-z][a-z0-9-]*)/g)) tags.add(pascal(match[1]!))
    for (const match of text.matchAll(/<(El[A-Z][A-Za-z0-9]*)/g)) tags.add(match[1]!)
    if (tags.size > 0) byFile.set(path, tags)
  }
  return byFile
}

describe('Element Plus explicit registration', () => {
  const newApp = () => host.createApp({ render: () => null })

  it('covers every <el-*> tag via global startup or consumer-local registration without overlap or unused entries', () => {
    const app = newApp()
    installElementPlus(app)
    const byFile = usedTagsByFile()
    const used = new Set<string>()
    for (const tags of byFile.values()) for (const tag of tags) used.add(tag)
    assert.ok(used.size > 20, `expected the app to use many Element Plus tags, found ${used.size}`)
    for (const name of used) {
      const isGlobal = app.component(name) !== undefined
      const isLocal = Object.hasOwn(LOCAL_ELEMENT_COMPONENTS, name)
      assert.ok(isGlobal || isLocal, `<${name}> is used under src/ but neither globally registered nor in LOCAL_ELEMENT_COMPONENTS`)
      assert.ok(!(isGlobal && isLocal), `<${name}> must not be both globally registered and in LOCAL_ELEMENT_COMPONENTS`)
    }
    for (const [path, tags] of byFile) {
      const text = sources[path]!
      for (const name of tags) {
        const localStyles = LOCAL_ELEMENT_COMPONENTS[name]
        if (!localStyles) continue
        assert.ok(!path.startsWith('../src/components/') && path !== '../src/App.vue', `${path} is shared shell/UI so ${name} cannot be route-local`)
        assert.ok(text.includes('registerLocalElementPlus('), `${path} uses <${name}> without calling registerLocalElementPlus(...)`)
        for (const cssFile of localStyles) {
          assert.ok(text.includes(`element-plus/theme-chalk/${cssFile}`), `${path} uses <${name}> without importing theme-chalk/${cssFile}`)
        }
      }
    }
    for (const component of ELEMENT_COMPONENTS) {
      const name = (component as unknown as { name?: string }).name
      assert.ok(typeof name === 'string' && used.has(name), `${String(name)} is registered globally but no template uses it`)
    }
    for (const name of Object.keys(LOCAL_ELEMENT_COMPONENTS)) {
      assert.ok(used.has(name), `${name} is listed in LOCAL_ELEMENT_COMPONENTS but no template uses it`)
    }
  })

  it('has no directive, service or global-property use that the subset does not provide', () => {
    const offenders: string[] = []
    for (const [path, text] of appSources) {
      // v-loading / v-infinite-scroll / v-popover directives and the ElMessage, ElNotification, ElLoading services.
      if (/\bv-(loading|infinite-scroll|popover)\b/.test(text)) offenders.push(`${path}: Element Plus directive`)
      if (/\bEl(Message|Notification|Loading|InfiniteScroll)\b/.test(text)) offenders.push(`${path}: Element Plus service`)
      if (/\$(message|notify|loading|alert|prompt|msgbox|messageBox|confirm)\b/.test(text)) offenders.push(`${path}: Element Plus global property`)
      if (/resolveComponent\(|resolveDirective\(/.test(text)) offenders.push(`${path}: dynamic component/directive resolution`)
    }
    assert.deepEqual(offenders, [], 'register the missing pieces in src/plugins/elementPlus.ts (and styles) before using them')
    const app = newApp()
    installElementPlus(app)
    assert.equal(ELEMENT_SERVICES.length, 0)
    assert.equal(app.directive('loading'), undefined)
  })

  it('imports nothing at runtime from the whole `element-plus` barrel or the full stylesheet', () => {
    const offenders: string[] = []
    for (const [path, text] of Object.entries(sources)) {
      for (const line of text.split('\n')) {
        if (/from\s+['"]element-plus['"]/.test(line) && !/^\s*import\s+type\b/.test(line)) offenders.push(`${path}: ${line.trim()}`)
        if (/element-plus\/dist\/index\.css/.test(line) && !/^\s*\/\//.test(line)) offenders.push(`${path}: ${line.trim()}`)
      }
    }
    assert.deepEqual(offenders, [])
    const main = sources['../src/main.ts']
    const appVue = sources['../src/App.vue']
    const boot = sources['../src/plugins/workbenchBoot.ts']
    assert.ok(main !== undefined && appVue !== undefined && boot !== undefined)
    assert.ok(!/use\(\s*ElementPlus/.test(main) && !/installElementPlus/.test(main) && !/elementPlusStyles/.test(main) && !/styles\/base\.css/.test(main), 'main.ts must stay free of eager Element Plus JS/CSS')
    assert.ok(/tokens\.css/.test(main) && /foundation\.css/.test(main) && /bindWorkbenchApp/.test(main), 'main.ts loads shared tokens + native foundation and binds the single app')
    assert.ok(!/AppShell/.test(appVue) && !/<el-/.test(appVue), 'App.vue must not eagerly import AppShell or render <el-*> on public/standalone routes')
    assert.ok(boot.indexOf('./elementPlusStyles') >= 0 && boot.indexOf('../styles/base.css') > boot.indexOf('./elementPlusStyles'), 'workbenchBoot.ts loads elementPlusStyles before base.css')
  })

  it('reaches the MessageBox implementation only through the shared on-demand loader', () => {
    const offenders = appSources.filter(([, text]) => text.includes('ElMessageBox')).map(([path]) => path)
    assert.deepEqual(offenders, [], 'use loadMessageBox() instead of importing ElMessageBox eagerly')
    const sessionControl = sources['../src/components/auth/SessionControl.vue']
    assert.ok(sessionControl !== undefined && sessionControl.includes('../../plugins/messageBox') && !sessionControl.includes('elementPlus'), 'SessionControl must import standalone messageBox.ts so /agent pulls no ELEMENT_COMPONENTS')
  })

  it('keeps startup elementPlusStyles.ts aligned with ELEMENT_COMPONENTS while local widgets and MessageBox load CSS on demand', () => {
    const styles = sources['../src/plugins/elementPlusStyles.ts']
    const messageBox = sources['../src/plugins/messageBox.ts']
    const baseCss = sources['../src/styles/base.css']
    const foundationCss = sources['../src/styles/foundation.css']
    assert.ok(styles !== undefined && messageBox !== undefined && baseCss !== undefined && foundationCss !== undefined)
    const imported = new Set([...styles.matchAll(/components\/([a-z-]+)\/style\/css/g)].map((match) => match[1]))
    const kebab = (name: string): string => name.replace(/^El/, '').replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()
    for (const component of ELEMENT_COMPONENTS) {
      const name = (component as unknown as { name?: string }).name
      assert.ok(imported.has(kebab(String(name))), `no startup style entry for ${String(name)}`)
    }
    for (const localName of Object.keys(LOCAL_ELEMENT_COMPONENTS)) {
      assert.ok(!imported.has(kebab(localName)), `route-local style components/${kebab(localName)}/style/css must not stay in startup elementPlusStyles.ts`)
    }
    assert.ok(!imported.has('message-box'), 'message-box/style/css must load on demand inside loadMessageBox()')
    assert.ok(messageBox.includes("import('element-plus/theme-chalk/el-message-box.css')"), 'loadMessageBox() must load el-message-box.css')
    assert.ok(baseCss.includes(':root .el-message-box') && foundationCss.includes(':root .el-message-box'), 'MessageBox theme overrides must outrank lazily loaded el-message-box.css')
    assert.ok(baseCss.includes(':root[data-theme]') && foundationCss.includes(':root[data-theme]'), ':root[data-theme] compact sizing must outrank lazily loaded theme-chalk/base.css')
    assert.ok(imported.has('base'), 'theme variables (base) must be loaded')
  })

  it('installs the zh-CN locale app-wide, binds lazily loaded MessageBox and local plugins to the installed app', async () => {
    const app = newApp()
    installElementPlus(app)
    const injected = app.runWithContext(() => inject(configProviderContextKey)) as { value: { locale: { name: string; el: Record<string, Record<string, unknown>> } } } | undefined
    assert.ok(injected !== undefined, 'the global config must be provided on the app')
    const locale = injected.value.locale
    assert.equal(locale.name, 'zh-cn')
    assert.equal(locale.el.datepicker?.year, '年')
    assert.equal(locale.el.pagination?.goto, '前往')
    assert.equal(locale.el.messagebox?.confirm, '确定')
    assert.equal((useGlobalConfig('locale').value as { name: string }).name, 'zh-cn')
    const messageBox = await loadMessageBox()
    assert.equal((messageBox as unknown as { _context: unknown })._context, (app as unknown as { _context: unknown })._context)
    const syntheticLocal = { install: (target: typeof app) => void target.component('ElSyntheticLocalProbe', { render: () => null }) }
    registerLocalElementPlus(syntheticLocal)
    assert.ok(app.component('ElSyntheticLocalProbe') !== undefined, 'registerLocalElementPlus must install on the active app')
  })
})

// ================================================================ 2) CopyButton / useCopy
interface ClipboardStub {
  writeText: (text: string) => Promise<void>
}
function setClipboard(stub: ClipboardStub | undefined): void {
  Object.defineProperty(globalThis.navigator, 'clipboard', { value: stub, configurable: true, writable: true })
}

describe('CopyButton manual-copy dialog', () => {
  let dialogSetups = 0
  let inputSetups = 0
  afterEach(() => setClipboard(undefined))

  function mount(text: string) {
    dialogSetups = 0
    inputSetups = 0
    const root = newNode('root')
    const app = host.createApp(CopyButton as Component, { text, label: 'SYN-1' })
    app.component('ElDialog', recordingStub('el-dialog', () => (dialogSetups += 1)))
    app.component('ElInput', recordingStub('el-input', () => (inputSetups += 1)))
    app.config.errorHandler = (error) => runtimeErrors.push(error)
    app.mount(root)
    const button = (): HostNode => findAll(root, (n) => n.tag === 'button')[0]!
    const dialogs = (): HostNode[] => findAll(root, (n) => n.tag === 'el-dialog')
    const click = async (): Promise<void> => {
      ;(button().props.onClick as (event: unknown) => void)({ stopPropagation: () => {} })
      await flush()
    }
    return { root, app, button, dialogs, click }
  }

  it('does not instantiate the dialog (or its textarea) while nothing failed, nor after a successful copy', async () => {
    const written: string[] = []
    setClipboard({ writeText: async (value) => void written.push(value) })
    const view = mount('SYN-ID-0001')
    assert.equal(view.dialogs().length, 0)
    assert.equal(dialogSetups, 0)
    assert.equal(inputSetups, 0)
    await view.click()
    assert.deepEqual(written, ['SYN-ID-0001'])
    assert.ok(hasClass(view.button(), 'copy--copied'))
    assert.equal(dialogSetups, 0, 'a successful copy must never create the fallback dialog')
    view.app.unmount()
  })

  it('opens the fallback with the exact original text after a failed copy, then closes and reopens it', async () => {
    setClipboard({ writeText: () => Promise.reject(new Error('denied')) })
    const original = '  SYN-A1\n"quoted" 中文\t尾 '
    const view = mount(original)
    assert.equal(dialogSetups, 0)
    await view.click()
    assert.ok(hasClass(view.button(), 'copy--failed'))
    assert.equal(dialogSetups, 1)
    const dialog = view.dialogs()[0]!
    assert.equal(attr(dialog, 'model-value'), true)
    assert.equal(attr(dialog, 'title'), t('copy.manualTitle'))
    assert.ok(textOf(dialog).includes(t('copy.manualHint')))
    const input = findAll(dialog, (n) => n.tag === 'el-input')[0]!
    assert.equal(attr(input, 'model-value'), original, 'the textarea must hold the exact original text')
    assert.equal(attr(input, 'type'), 'textarea')
    assert.ok(attr(input, 'readonly') === '' || attr(input, 'readonly') === true, 'the textarea stays read-only')

    ;(dialog.props['onUpdate:modelValue'] as (open: boolean) => void)(false)
    await flush()
    assert.equal(attr(view.dialogs()[0]!, 'model-value'), false)
    assert.ok(hasClass(view.button(), 'copy--idle'))
    assert.equal(dialogSetups, 1, 'closing keeps the mounted dialog so its close transition and focus return still run')

    await view.click()
    assert.equal(attr(view.dialogs()[0]!, 'model-value'), true)
    assert.equal(attr(findAll(view.dialogs()[0]!, (n) => n.tag === 'el-input')[0]!, 'model-value'), original)
    assert.equal(dialogSetups, 1, 'reopening reuses the mounted dialog')
    view.app.unmount()
  })

  it('shows the fallback when the clipboard API is unavailable', async () => {
    setClipboard(undefined)
    const view = mount('SYN-NO-API')
    await view.click()
    assert.equal(dialogSetups, 1)
    assert.equal(attr(findAll(view.dialogs()[0]!, (n) => n.tag === 'el-input')[0]!, 'model-value'), 'SYN-NO-API')
    view.app.unmount()
  })

  it('renders many cells without any dialog instance', async () => {
    setClipboard({ writeText: async () => {} })
    dialogSetups = 0
    const root = newNode('root')
    const app = host.createApp({ render: () => Array.from({ length: 200 }, (_v, i) => h(CopyButton as Component, { text: `SYN-${i}`, label: `SYN-${i}`, icon: true })) })
    app.component('ElDialog', recordingStub('el-dialog', () => (dialogSetups += 1)))
    app.component('ElInput', recordingStub('el-input'))
    app.config.errorHandler = (error) => runtimeErrors.push(error)
    app.mount(root)
    assert.equal(findAll(root, (n) => n.tag === 'button').length, 200)
    assert.equal(dialogSetups, 0)
    app.unmount()
  })
})

describe('useCopy timer ownership', () => {
  afterEach(() => setClipboard(undefined))

  it('clears the 2s reset timer when its scope is disposed and schedules none for a late-settling write', async () => {
    const realSet = globalThis.setTimeout
    const realClear = globalThis.clearTimeout
    const scheduled: Array<{ id: unknown; ms: number | undefined }> = []
    const cleared: unknown[] = []
    globalThis.setTimeout = ((fn: () => void, ms?: number) => {
      const id = realSet(fn, ms)
      scheduled.push({ id, ms })
      return id
    }) as typeof setTimeout
    globalThis.clearTimeout = ((id: Parameters<typeof clearTimeout>[0]) => {
      cleared.push(id)
      realClear(id)
    }) as typeof clearTimeout
    try {
      setClipboard({ writeText: async () => {} })
      const scope = effectScope()
      const handle = scope.run(() => useCopy())!
      assert.equal(await handle.copy('SYN-1'), true)
      assert.equal(handle.status.value, 'copied')
      const reset = scheduled.find((entry) => entry.ms === 2000)
      assert.ok(reset, 'the copied -> idle reset is still scheduled while the owner lives')
      scope.stop()
      assert.ok(cleared.includes(reset.id), 'disposing the owner must clear the reset timer')

      let release!: () => void
      setClipboard({ writeText: () => new Promise<void>((resolve) => (release = resolve)) })
      const scope2 = effectScope()
      const handle2 = scope2.run(() => useCopy())!
      const before = scheduled.filter((entry) => entry.ms === 2000).length
      const pending = handle2.copy('SYN-2')
      scope2.stop()
      release()
      assert.equal(await pending, true, 'the copy result is unchanged')
      assert.equal(scheduled.filter((entry) => entry.ms === 2000).length, before, 'no reset timer may outlive a disposed owner')

      // Outside any scope the composable still works (no scope to attach the cleanup to).
      setClipboard({ writeText: () => Promise.reject(new Error('denied')) })
      const loose = useCopy()
      assert.equal(await loose.copy('SYN-3'), false)
      assert.equal(loose.manualText.value, 'SYN-3')
      loose.dismissManual()
      assert.equal(loose.manualText.value, null)
      assert.equal(loose.status.value, 'idle')
    } finally {
      globalThis.setTimeout = realSet
      globalThis.clearTimeout = realClear
    }
  })
})

// ================================================================ 3) EChart host
const globals = globalThis as unknown as Record<string, unknown>

class FakeIntersectionObserver {
  static all: FakeIntersectionObserver[] = []
  observed: unknown[] = []
  disconnected = false
  constructor(
    readonly callback: (entries: Array<{ isIntersecting: boolean }>) => void,
    readonly options: { rootMargin?: string } | undefined,
  ) {
    FakeIntersectionObserver.all.push(this)
  }
  observe(el: unknown): void {
    this.observed.push(el)
  }
  unobserve(): void {}
  disconnect(): void {
    this.disconnected = true
  }
  fire(isIntersecting: boolean): void {
    if (!this.disconnected) this.callback([{ isIntersecting }])
  }
}

class FakeResizeObserver {
  static all: FakeResizeObserver[] = []
  observed: unknown[] = []
  disconnected = false
  constructor(readonly callback: () => void) {
    FakeResizeObserver.all.push(this)
  }
  observe(el: unknown): void {
    this.observed.push(el)
  }
  unobserve(): void {}
  disconnect(): void {
    this.disconnected = true
  }
  fire(): void {
    if (!this.disconnected) this.callback()
  }
}

class FakeChart {
  setOptions: Array<{ option: unknown; notMerge: unknown }> = []
  resizes = 0
  disposes = 0
  handlers = new Map<string, (event: unknown) => void>()
  order: string[] = []
  setOption(option: unknown, notMerge: unknown): void {
    this.setOptions.push({ option, notMerge })
    this.order.push('setOption')
  }
  resize(): void {
    this.resizes += 1
    this.order.push('resize')
  }
  dispose(): void {
    this.disposes += 1
  }
  on(name: string, handler: (event: unknown) => void): void {
    this.handlers.set(name, handler)
  }
}

describe('EChart host', () => {
  let frames = new Map<number, () => void>()
  let nextFrame = 1
  let charts: FakeChart[] = []
  let inits: Array<{ el: unknown; options: unknown }> = []
  let loads = 0
  let engineGate: { promise: Promise<ChartEngine>; resolve: () => void; reject: (error: unknown) => void }
  const saved: Record<string, unknown> = {}
  let consoleErrors: unknown[][] = []
  let realConsoleError: typeof console.error

  const engine: ChartEngine = {
    init: (el, _theme, options) => {
      inits.push({ el, options })
      const chart = new FakeChart()
      charts.push(chart)
      return chart as unknown as ChartInstance
    },
  }

  function newGate(): typeof engineGate {
    let resolve!: () => void
    let reject!: (error: unknown) => void
    const promise = new Promise<ChartEngine>((res, rej) => {
      resolve = () => res(engine)
      reject = rej
    })
    return { promise, resolve, reject }
  }

  const runFrames = (): void => {
    const queued = [...frames.entries()]
    frames = new Map()
    for (const [, callback] of queued) callback()
  }

  beforeEach(() => {
    frames = new Map()
    nextFrame = 1
    charts = []
    inits = []
    loads = 0
    consoleErrors = []
    FakeIntersectionObserver.all = []
    FakeResizeObserver.all = []
    for (const key of ['requestAnimationFrame', 'cancelAnimationFrame', 'IntersectionObserver', 'ResizeObserver']) saved[key] = globals[key]
    globals.requestAnimationFrame = (callback: () => void): number => {
      const id = nextFrame++
      frames.set(id, callback)
      return id
    }
    globals.cancelAnimationFrame = (id: number): void => {
      frames.delete(id)
    }
    globals.IntersectionObserver = FakeIntersectionObserver
    globals.ResizeObserver = FakeResizeObserver
    realConsoleError = console.error
    console.error = (...args: unknown[]) => void consoleErrors.push(args)
    engineGate = newGate()
    setChartEngineLoader(() => {
      loads += 1
      return engineGate.promise
    })
  })

  afterEach(() => {
    for (const key of Object.keys(saved)) {
      if (saved[key] === undefined) delete globals[key]
      else globals[key] = saved[key]
    }
    console.error = realConsoleError
    setChartEngineLoader(null)
  })

  const optionOf = (n: number): TrendChartOption => ({ series: [{ type: 'line', data: [n] }] }) as TrendChartOption

  function mountChart(width = 400, height = 168) {
    const option = shallowRef<TrendChartOption>(optionOf(1))
    const picks: ChartPick[] = []
    const root = newNode('root')
    const app = host.createApp({
      render: () => h(EChart as Component, { option: option.value, height: '168px', label: 'Trend chart', onPick: (pick: ChartPick) => picks.push(pick) }),
    })
    app.config.errorHandler = (error) => runtimeErrors.push(error)
    app.mount(root)
    const el = root.children[0]!
    el.clientWidth = width
    el.clientHeight = height
    return { app, root, el, option, picks }
  }

  const intersect = async (index = 0): Promise<void> => {
    FakeIntersectionObserver.all[index]!.fire(true)
    await flush()
  }

  it('keeps host height/role/aria-label from the first render and builds nothing until near the viewport', async () => {
    const view = mountChart()
    assert.equal(view.el.props.role, 'img')
    assert.equal(view.el.props['aria-label'], 'Trend chart')
    assert.deepEqual(view.el.props.style, { height: '168px' })
    assert.equal(loads, 0, 'engine must not load for an off-screen chart')
    assert.equal(inits.length, 0)
    const io = FakeIntersectionObserver.all[0]!
    assert.deepEqual(io.observed, [view.el])
    assert.equal(io.options?.rootMargin, '240px', 'bounded near-viewport margin')
    assert.equal(FakeResizeObserver.all.length, 0, 'no resize observation before a chart exists')
    io.fire(false)
    await flush()
    assert.equal(loads, 0, 'a non-intersecting entry must not trigger initialisation')
    view.option.value = optionOf(2)
    await flush()
    assert.equal(loads, 0, 'option updates of an unbuilt chart load nothing')
    assert.equal(frames.size, 0, 'and schedule nothing')
    view.app.unmount()
    assert.equal(io.disconnected, true)
  })

  it('builds once near the viewport with the latest option, canvas renderer and click wiring; never tears down afterwards', async () => {
    const view = mountChart()
    await intersect()
    assert.equal(loads, 1)
    assert.equal(inits.length, 0, 'still waiting for the async engine')
    view.option.value = optionOf(2) // arrives while the engine is loading
    await flush()
    engineGate.resolve()
    await flush()
    assert.equal(inits.length, 1)
    assert.deepEqual(inits[0]!.options, { renderer: 'canvas' })
    assert.equal(toRaw(inits[0]!.el as object), view.el, 'the chart is initialised on the host element') // plain test nodes are proxied by the template ref; DOM elements are not
    const chart = charts[0]!
    assert.equal(chart.setOptions.length, 1)
    assert.deepEqual(chart.setOptions[0]!.option, optionOf(2), 'the option that arrived during loading wins')
    assert.equal(chart.setOptions[0]!.notMerge, true)
    assert.equal(FakeIntersectionObserver.all[0]!.disconnected, true, 'visibility is observed only until first build')
    assert.equal(FakeResizeObserver.all.length, 1)
    assert.deepEqual(FakeResizeObserver.all[0]!.observed, [view.el])
    assert.equal(chart.disposes, 0)
    assert.equal(frames.size, 0)
    view.app.unmount()
  })

  it('loads the engine once for many charts', async () => {
    const a = mountChart()
    const b = mountChart()
    await intersect(0)
    await intersect(1)
    assert.equal(loads, 1)
    engineGate.resolve()
    await flush()
    assert.equal(charts.length, 2)
    a.app.unmount()
    b.app.unmount()
  })

  it('falls back to native initialisation at mount when IntersectionObserver is unavailable', async () => {
    delete globals.IntersectionObserver
    const view = mountChart()
    await flush()
    assert.equal(loads, 1)
    engineGate.resolve()
    await flush()
    assert.equal(charts.length, 1)
    assert.equal(charts[0]!.setOptions.length, 1)
    view.app.unmount()
  })

  it('coalesces option updates into one animation frame and applies the latest option', async () => {
    const view = mountChart()
    await intersect()
    engineGate.resolve()
    await flush()
    const chart = charts[0]!
    view.option.value = optionOf(2)
    await flush()
    view.option.value = optionOf(3)
    await flush()
    view.option.value = optionOf(4)
    await flush()
    assert.equal(chart.setOptions.length, 1, 'nothing is applied before the frame')
    assert.equal(frames.size, 1, 'a single frame is requested for all three updates')
    runFrames()
    assert.equal(chart.setOptions.length, 2)
    assert.deepEqual(chart.setOptions[1]!.option, optionOf(4))
    assert.equal(chart.setOptions[1]!.notMerge, true)
    assert.equal(chart.resizes, 0, 'an option change alone does not resize')
    view.app.unmount()
  })

  it('ignores the redundant initial and unchanged-size resize callbacks, and coalesces real size changes', async () => {
    const view = mountChart()
    await intersect()
    engineGate.resolve()
    await flush()
    const chart = charts[0]!
    const ro = FakeResizeObserver.all[0]!
    ro.fire() // the observer's initial callback: same size as at init
    ro.fire()
    assert.equal(frames.size, 0)
    assert.equal(chart.resizes, 0)

    view.el.clientWidth = 520
    ro.fire()
    view.el.clientWidth = 600
    ro.fire()
    ro.fire()
    assert.equal(frames.size, 1, 'one frame for any number of callbacks')
    runFrames()
    assert.equal(chart.resizes, 1)
    ro.fire() // unchanged since the last handled size
    assert.equal(frames.size, 0)

    // An option change and a size change in the same frame: one frame, option first, then one resize.
    view.option.value = optionOf(9)
    await flush()
    view.el.clientHeight = 200
    ro.fire()
    assert.equal(frames.size, 1)
    chart.order = []
    runFrames()
    assert.deepEqual(chart.order, ['setOption', 'resize'])
    view.app.unmount()
  })

  it('maps clicks to picks and ignores marks without identity', async () => {
    const view = mountChart()
    await intersect()
    engineGate.resolve()
    await flush()
    const click = charts[0]!.handlers.get('click')!
    click({ seriesId: 'reason-a', name: '2026-W01', seriesName: 'ignored' })
    click({ seriesName: 'Series B', name: '2026-W02' })
    click({ seriesId: '', name: 'x' })
    click({ seriesId: 'a', name: '' })
    click(null)
    click('text')
    assert.deepEqual(view.picks, [
      { seriesId: 'reason-a', name: '2026-W01' },
      { seriesId: 'Series B', name: '2026-W02' },
    ])
    view.app.unmount()
  })

  it('creates nothing when unmounted before the async engine resolves', async () => {
    const view = mountChart()
    await intersect()
    assert.equal(loads, 1)
    view.app.unmount()
    engineGate.resolve()
    await flush()
    assert.equal(inits.length, 0)
    assert.equal(charts.length, 0)
    assert.equal(FakeResizeObserver.all.length, 0)
    assert.deepEqual(consoleErrors, [])
  })

  it('disposes the instance, both observers and any pending frame on unmount', async () => {
    const view = mountChart()
    await intersect()
    engineGate.resolve()
    await flush()
    const chart = charts[0]!
    view.option.value = optionOf(5)
    await flush()
    assert.equal(frames.size, 1)
    view.app.unmount()
    assert.equal(chart.disposes, 1)
    assert.equal(FakeResizeObserver.all[0]!.disconnected, true)
    assert.equal(FakeIntersectionObserver.all[0]!.disconnected, true)
    assert.equal(frames.size, 0, 'the pending frame is cancelled')
    runFrames()
    assert.equal(chart.setOptions.length, 1)
  })

  it('reports a failed engine load and retries on the next option update', async () => {
    const view = mountChart()
    await intersect()
    engineGate.reject(new Error('chunk failed'))
    await flush()
    assert.equal(consoleErrors.length, 1, 'the failure is reported, not swallowed')
    assert.equal(inits.length, 0)
    engineGate = newGate()
    view.option.value = optionOf(2)
    await flush()
    assert.equal(loads, 2, 'a fresh load is attempted')
    engineGate.resolve()
    await flush()
    assert.equal(charts.length, 1)
    assert.deepEqual(charts[0]!.setOptions[0]!.option, optionOf(2))
    view.app.unmount()
  })
})

// ================================================================ 4) The real lazy engine
describe('real lazy chart engine', () => {
  it('registers line + bar + grid + legend + tooltip + aria so the existing option shapes render', async () => {
    setChartEngineLoader(null)
    const loaded = await loadChartEngine()
    assert.equal(typeof loaded.init, 'function')
    assert.equal(await loadChartEngine(), loaded, 'the engine is loaded once and shared')

    // Render in ECharts' SSR mode (no DOM). The SVG renderer is registered only for this test; the app uses canvas.
    const [core, renderers] = await Promise.all([import('echarts/core'), import('echarts/renderers')])
    core.use([renderers.SVGRenderer])
    const chart = core.init(null, undefined, { renderer: 'svg', ssr: true, width: 320, height: 200 })
    chart.setOption(
      {
        animation: false,
        aria: { enabled: true },
        legend: { data: ['Line', 'Bar'] },
        tooltip: { trigger: 'axis' },
        grid: { left: 8, right: 8, top: 24, bottom: 24 },
        xAxis: { type: 'category', data: ['W1', 'W2', 'W3'] },
        yAxis: { type: 'value' },
        series: [
          { id: 'line', name: 'Line', type: 'line', data: [1, 3, null] },
          { id: 'bar', name: 'Bar', type: 'bar', data: [2, 1, 4] },
        ],
      },
      true,
    )
    const svg = chart.renderToSVGString()
    assert.ok(svg.includes('<path'), 'line/bar series and axes must render')
    chart.dispose()
  })
})
