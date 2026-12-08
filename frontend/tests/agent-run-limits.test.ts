// Agent per-message execution limits (settings UI, types, parser, save wiring). Offline evidence only: pure parsers/helpers, the
// REAL settings page mounted in a plain-object host against a stubbed fetch (only /api/agent/settings is ever answered), and
// source checks. No browser, no network, no model, no business API. Fixtures are SYNTHETIC; passing proves neither visual layout
// nor real interaction in a browser, nor the real service seam.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createRenderer, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { parseRunLimits, parseSettings } from '../src/api/agent'
import { t } from '../src/i18n'
import { enAgent } from '../src/i18n/en.agent'
import { zhCNAgent } from '../src/i18n/zh-CN.agent'
import { DEFAULT_RUN_LIMITS, RUN_LIMIT_BOUNDS, RUN_LIMIT_KEYS, type RunLimits, type Settings } from '../src/types/agent'
import { buildSettingsWrite, channelToWrite, withChannelEnabled } from '../src/views/agent/agentModel'
import {
  buildRunLimitsWrite,
  draftFromRunLimits,
  parseLimitText,
  runLimitsDraftDirty,
  runLimitsFromDraft,
  validateRunLimitsDraft,
} from '../src/views/agent/agentRunLimits'
import AgentSettingsView from '../src/views/agent/AgentSettingsView.vue'

const sources = import.meta.glob(['../src/views/agent/AgentSettingsView.vue', '../src/views/agent/AgentRunLimits.vue', '../src/views/agent/useAgentRunLimits.ts', '../src/views/agent/agentRunLimits.ts'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>
const src = (name: string): string => sources[`../src/views/agent/${name}`]!.replace(/\r\n/g, '\n')

const limitsOf = (patch: Partial<RunLimits> = {}): RunLimits => ({ maxBusinessReads: 60, maxModelSteps: 32, timeoutSeconds: 600, ...patch })
const SELECTION = { channelId: 'c1', modelId: 'm1', thinkingLevel: 'auto' }
const rawModel = { id: 'm1', name: 'M1', enabled: true, reasoningMode: 'none', thinkingLevels: ['auto'], contextWindow: 32768, maxTokens: 4096, supportsImages: false }
const rawChannel = (id: string, name: string): Record<string, unknown> => ({
  id, name, baseUrl: 'https://llm.invalid/v1', protocol: 'openai-completions', enabled: true, hasKey: true, maskedKey: '••••••••', models: [rawModel],
})
const rawSettings = (patch: Record<string, unknown> = {}): Record<string, unknown> => ({
  revision: 3, channels: [rawChannel('c1', 'Alpha'), rawChannel('c2', 'Beta')], defaultSelection: SELECTION, runLimits: limitsOf(), ...patch,
})

// ---------------------------------------------------------------- F1: parser
describe('run limits parsing (F1)', () => {
  it('parses finite limits, per-field null and the inclusive bounds exactly', () => {
    assert.deepEqual(parseSettings(rawSettings()).runLimits, limitsOf())
    assert.deepEqual(parseSettings(rawSettings({ runLimits: { maxBusinessReads: 1, maxModelSteps: 1, timeoutSeconds: 1 } })).runLimits, limitsOf({ maxBusinessReads: 1, maxModelSteps: 1, timeoutSeconds: 1 }))
    assert.deepEqual(
      parseSettings(rawSettings({ runLimits: { maxBusinessReads: 10000, maxModelSteps: 1000, timeoutSeconds: 86400 } })).runLimits,
      limitsOf({ maxBusinessReads: 10000, maxModelSteps: 1000, timeoutSeconds: 86400 }),
    )
    assert.deepEqual(parseSettings(rawSettings({ runLimits: { maxBusinessReads: null, maxModelSteps: 5, timeoutSeconds: null } })).runLimits, limitsOf({ maxBusinessReads: null, maxModelSteps: 5, timeoutSeconds: null }))
    assert.deepEqual(parseRunLimits({ maxBusinessReads: null, maxModelSteps: null, timeoutSeconds: null }), { maxBusinessReads: null, maxModelSteps: null, timeoutSeconds: null })
  })

  it('gives a legacy response without runLimits the effective defaults 60 / 32 / 600, as a fresh copy', () => {
    const legacy = rawSettings()
    delete legacy.runLimits
    const parsed = parseSettings(legacy)
    assert.deepEqual(parsed.runLimits, { maxBusinessReads: 60, maxModelSteps: 32, timeoutSeconds: 600 })
    parsed.runLimits.maxBusinessReads = 1
    assert.equal(DEFAULT_RUN_LIMITS.maxBusinessReads, 60, 'the shared defaults are never aliased')
    assert.equal(parseSettings({ ...legacy, runLimits: undefined }).runLimits.maxModelSteps, 32)
  })

  it('keeps revision, channels and default selection parsing untouched', () => {
    const parsed = parseSettings(rawSettings({ revision: 9 }))
    assert.equal(parsed.revision, 9)
    assert.deepEqual(parsed.channels.map((channel) => channel.id), ['c1', 'c2'])
    assert.deepEqual(parsed.defaultSelection, SELECTION)
  })

  const bad: Array<[string, unknown]> = [
    ['explicit null object', null],
    ['an array', []],
    ['a string', '60/32/600'],
    ['an empty object (partial)', {}],
    ['a missing key', { maxBusinessReads: 60, maxModelSteps: 32 }],
    ['an undefined key', { maxBusinessReads: 60, maxModelSteps: 32, timeoutSeconds: undefined }],
    ['zero reads', { ...limitsOf(), maxBusinessReads: 0 }],
    ['negative steps', { ...limitsOf(), maxModelSteps: -1 }],
    ['fractional timeout', { ...limitsOf(), timeoutSeconds: 1.5 }],
    ['numeric string', { ...limitsOf(), maxBusinessReads: '60' }],
    ['boolean', { ...limitsOf(), maxModelSteps: true }],
    ['reads over 10000', { ...limitsOf(), maxBusinessReads: 10001 }],
    ['steps over 1000', { ...limitsOf(), maxModelSteps: 1001 }],
    ['timeout over 86400', { ...limitsOf(), timeoutSeconds: 86401 }],
    ['infinity', { ...limitsOf(), timeoutSeconds: Number.POSITIVE_INFINITY }],
    ['NaN', { ...limitsOf(), maxBusinessReads: Number.NaN }],
  ]
  for (const [name, value] of bad) {
    it(`rejects ${name} instead of silently using defaults`, () => {
      assert.throws(() => parseSettings(rawSettings({ runLimits: value })))
    })
  }
})

// ---------------------------------------------------------------- F2/F3: pure helpers
describe('run limits drafts and payloads (F2, F3)', () => {
  const settings = (patch: Partial<Settings> = {}): Settings => parseSettings({ ...rawSettings(), ...patch })

  it('shows persisted values including null, and offers the default to come back to', () => {
    const draft = draftFromRunLimits(limitsOf({ maxModelSteps: null }))
    assert.deepEqual(draft.maxModelSteps, { unlimited: true, value: '32' })
    assert.deepEqual(draft.maxBusinessReads, { unlimited: false, value: '60' })
    assert.deepEqual(runLimitsFromDraft(draft), limitsOf({ maxModelSteps: null }))
    assert.equal(runLimitsDraftDirty(draft, limitsOf({ maxModelSteps: null })), false)
    assert.equal(runLimitsDraftDirty(draft, limitsOf()), true)
  })

  it('validates strict whole numbers per field with the exact inclusive bounds', () => {
    for (const [key, { min, max }] of Object.entries(RUN_LIMIT_BOUNDS) as Array<[keyof RunLimits, { min: number; max: number }]>) {
      assert.equal(parseLimitText(key, String(min)), min)
      assert.equal(parseLimitText(key, ` ${max} `), max)
      assert.equal(parseLimitText(key, String(min - 1)), null)
      assert.equal(parseLimitText(key, String(max + 1)), null)
      for (const text of ['', '  ', '0', '-1', '+5', '1.5', '1e3', '0x10', 'abc', '5 6', '１２']) assert.equal(parseLimitText(key, text), null, `${key}: "${text}"`)
    }
  })

  it('unlimited is independent per field and ignores the typed text; an invalid enabled field blocks the whole save', () => {
    const draft = draftFromRunLimits(limitsOf())
    draft.maxBusinessReads.unlimited = true
    draft.maxBusinessReads.value = 'garbage'
    assert.deepEqual(runLimitsFromDraft(draft), limitsOf({ maxBusinessReads: null }))
    assert.deepEqual(validateRunLimitsDraft(draft), [])
    draft.timeoutSeconds.value = '0'
    assert.deepEqual(validateRunLimitsDraft(draft).map((issue) => issue.field), ['timeoutSeconds'])
    assert.equal(runLimitsFromDraft(draft), null)
    assert.equal(buildRunLimitsWrite(settings(), draft), null)
    assert.equal(runLimitsDraftDirty(draft, limitsOf({ maxBusinessReads: null })), true, 'an invalid field still counts as a pending edit')
  })

  it('explicit limits save carries the 3 limits, all channels without keys, the saved default and the revision', () => {
    const current = settings({ revision: 7 })
    const draft = draftFromRunLimits(current.runLimits)
    draft.maxBusinessReads.value = '500'
    draft.timeoutSeconds.unlimited = true
    const body = buildRunLimitsWrite(current, draft)!
    assert.equal(body.revision, 7)
    assert.deepEqual(body.runLimits, { maxBusinessReads: 500, maxModelSteps: 32, timeoutSeconds: null })
    assert.deepEqual(body.channels, current.channels.map(channelToWrite))
    assert.deepEqual(body.defaultSelection, SELECTION)
    for (const channel of body.channels) for (const forbidden of ['apiKey', 'hasKey', 'maskedKey']) assert.equal(forbidden in channel, false, forbidden)
  })

  it('channel/default builders never send runLimits (the service keeps its current effective limits)', () => {
    const current = settings()
    assert.equal('runLimits' in buildSettingsWrite(current.revision, current.channels.map(channelToWrite), null), false)
    assert.equal('runLimits' in buildSettingsWrite(current.revision, withChannelEnabled(current.channels, 'c2', false), current.defaultSelection), false)
    assert.deepEqual(buildSettingsWrite(1, [], null, limitsOf({ timeoutSeconds: null })).runLimits, limitsOf({ timeoutSeconds: null }))
  })
})

// ---------------------------------------------------------------- bilingual keys
describe('run limits i18n (F4)', () => {
  const keys = Object.keys(enAgent).filter((key) => key.startsWith('agent.limits.'))
  const params = (text: string): string[] => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]!).sort()

  it('has the same agent.limits.* keys and {placeholders} in English and Chinese', () => {
    assert.ok(keys.length >= 20)
    assert.deepEqual(keys, Object.keys(zhCNAgent).filter((key) => key.startsWith('agent.limits.')))
    for (const key of keys) {
      assert.deepEqual(params((zhCNAgent as Record<string, string>)[key]!), params((enAgent as Record<string, string>)[key]!), key)
      assert.notEqual((enAgent as Record<string, string>)[key]!.trim(), '', key)
    }
  })

  it('states defaults, next-message timing, cost/time risk, stop availability and the unaffected caps', () => {
    for (const bundle of [enAgent, zhCNAgent] as Array<Record<string, string>>) {
      assert.ok(bundle['agent.limits.note']!.includes('{reads}') && bundle['agent.limits.note']!.includes('{seconds}'))
      assert.ok(bundle['agent.limits.reads.hint']!.includes('{min}') && bundle['agent.limits.reads.hint']!.includes('{max}'))
    }
    assert.match(enAgent['agent.limits.note'], /next message/i)
    assert.match(enAgent['agent.limits.risk'], /tokens/i)
    assert.match(enAgent['agent.limits.risk'], /Stop/)
    assert.match(enAgent['agent.limits.scope'], /pagination/i)
    assert.match(enAgent['agent.limits.timeout.hint'], /network timeouts/i)
    assert.match(enAgent['agent.limits.reads.hint'], /not conversation turns/i)
    assert.match(enAgent['agent.limits.steps.hint'], /compaction/i)
  })
})

// ---------------------------------------------------------------- the real settings page (plain-object host, stubbed fetch)
interface FNode { tag: string; props: Record<string, unknown>; text: string; parent: FNode | null; children: FNode[]; style: Record<string, string>; value: string; addEventListener: () => void; removeEventListener: () => void; focus: () => void; options: unknown[] }
const noop = (): void => {}
const fnode = (tag: string, text = ''): FNode => ({ tag, props: {}, text, parent: null, children: [], style: {}, value: '', options: [], addEventListener: noop, removeEventListener: noop, focus: noop })
const insertNode = (el: FNode, parent: FNode, anchor?: FNode | null): void => {
  if (el.parent) el.parent.children.splice(el.parent.children.indexOf(el), 1)
  el.parent = parent
  const at = anchor ? parent.children.indexOf(anchor) : -1
  parent.children.splice(at < 0 ? parent.children.length : at, 0, el)
}
const host = createRenderer<FNode, FNode>({
  createElement: (tag) => fnode(tag),
  createText: (text) => fnode('#text', text),
  createComment: (text) => fnode('#comment', text),
  setText: (el, text) => { el.text = text },
  setElementText: (el, text) => { el.children = text === '' ? [] : [Object.assign(fnode('#text', text), { parent: el })] },
  patchProp: (el, key, _old, value) => { el.props[key] = value },
  parentNode: (el) => el.parent,
  nextSibling: (el) => el.parent?.children[el.parent.children.indexOf(el) + 1] ?? null,
  insert: insertNode,
  insertStaticContent: (content, parent, anchor) => {
    const staticNode = fnode('#static', content)
    insertNode(staticNode, parent, anchor)
    return [staticNode, staticNode]
  },
  remove: (el) => {
    if (el.parent) el.parent.children.splice(el.parent.children.indexOf(el), 1)
    el.parent = null
  },
  setScopeId: noop,
})
const all = (root: FNode): FNode[] => [root, ...root.children.flatMap(all)]
const textOf = (el: FNode): string => (el.tag === '#text' ? el.text : el.children.map(textOf).join(''))
const kebab = (name: string): string => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)
const prop = (el: FNode, name: string): unknown => el.props[name] ?? el.props[kebab(name)]

interface Call { url: string; method: string; body: Record<string, unknown> | null }
async function until(condition: () => boolean, label: string): Promise<void> {
  for (let i = 0; i < 400; i += 1) {
    if (condition()) return
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
  assert.fail(`timed out waiting for ${label}`)
}

/** In-memory stand-in for GET/PUT /api/agent/settings. Anything else (a model, test or chat endpoint) fails the test. */
function fakeService(initialLimits: unknown) {
  const state: { revision: number; channels: Array<Record<string, unknown>>; defaultSelection: unknown; runLimits: unknown } = {
    revision: 3, channels: [rawChannel('c1', 'Alpha'), rawChannel('c2', 'Beta')], defaultSelection: SELECTION, runLimits: initialLimits,
  }
  const calls: Call[] = []
  const puts: Call[] = []
  let conflict: unknown = null
  const snapshot = (): Response => {
    const body: Record<string, unknown> = { revision: state.revision, channels: state.channels, defaultSelection: state.defaultSelection }
    if (state.runLimits !== undefined) body.runLimits = state.runLimits
    return Response.json(body)
  }
  const original = globalThis.fetch
  globalThis.fetch = (async (url: RequestInfo | URL, init?: RequestInit) => {
    const call: Call = { url: String(url), method: init?.method ?? 'GET', body: typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : null }
    calls.push(call)
    if (call.url !== '/api/agent/settings') throw new Error(`unexpected request ${call.method} ${call.url}`)
    if (call.method === 'GET') return snapshot()
    if (call.method === 'PUT') {
      puts.push(call)
      if (conflict !== null) {
        state.revision += 1
        state.runLimits = conflict
        conflict = null
        return Response.json({ title: 'conflict', detail: 'The settings changed elsewhere.' }, { status: 409 })
      }
      const body = call.body!
      state.channels = (body.channels as Array<Record<string, unknown>>).map((write) => ({ ...write, hasKey: true, maskedKey: '••••••••' }))
      state.defaultSelection = body.defaultSelection
      if ('runLimits' in body) state.runLimits = body.runLimits
      state.revision += 1
      return snapshot()
    }
    throw new Error(`unexpected method ${call.method}`)
  }) as typeof fetch
  return { state, calls, puts, failNextWithConflict: (limits: unknown) => { conflict = limits }, restore: () => { globalThis.fetch = original } }
}

async function mountPage(): Promise<FNode> {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/agent', name: 'agent-chat', component: { render: () => null } },
      { path: '/agent/settings', name: 'agent-settings', component: AgentSettingsView },
      { path: '/', component: { render: () => null } },
    ],
  })
  await router.push('/agent/settings')
  await router.isReady()
  const root = fnode('root')
  const app = host.createApp(AgentSettingsView)
  app.use(router)
  app.config.warnHandler = () => {}
  app.mount(root)
  return root
}

const section = (root: FNode): FNode | undefined => all(root).find((el) => el.props['data-agent'] === 'run-limits')
const inputOf = (root: FNode, key: string): FNode => all(section(root)!).find((el) => el.tag === 'input' && el.props.id === `agent-limit-${key}`)!
const unlimitedOf = (root: FNode, key: string): FNode => {
  const label = t('agent.limits.unlimitedFor', { label: t(`agent.limits.${{ maxBusinessReads: 'reads', maxModelSteps: 'steps', timeoutSeconds: 'timeout' }[key as keyof RunLimits]}.label` as 'agent.limits.reads.label') })
  return all(section(root)!).find((el) => el.tag === 'input' && prop(el, 'ariaLabel') === label)!
}
const buttonOf = (root: FNode, label: string): FNode => all(root).find((el) => ['el-button', 'button'].includes(el.tag) && textOf(el).trim() === label)!
const type = async (root: FNode, key: string, value: string): Promise<void> => {
  ;(inputOf(root, key).props.onInput as (event: unknown) => void)({target:{value}})
  await nextTick()
}
const toggleUnlimited = async (root: FNode, key: string, value: boolean): Promise<void> => {
  ;(unlimitedOf(root, key).props.onChange as (event: unknown) => void)({target:{checked:value}})
  await nextTick()
}
const press = async (el: FNode): Promise<void> => {
  ;(el.props.onClick as () => void)()
  await nextTick()
}
const shownValue = (root: FNode, key: string): unknown => prop(inputOf(root, key), 'value')
const alerts = (root: FNode): string[] => all(section(root)!).filter((el) => el.props.role === 'alert').map(textOf)
const status = (root: FNode): string[] => all(section(root)!).filter((el) => el.props.role === 'status').map(textOf)

describe('the real settings page: explicit limits save (F2, F3, F4)', () => {
  it('renders three labelled numeric controls with their own Unlimited toggle and the explanatory boundaries', async () => {
    const service = fakeService(limitsOf({ maxModelSteps: null }))
    try {
      const root = await mountPage()
      await until(() => section(root) !== undefined, 'the limits section')
      assert.deepEqual(RUN_LIMIT_KEYS.map((key) => inputOf(root, key) !== undefined), [true, true, true])
      assert.equal(shownValue(root, 'maxBusinessReads'), '60')
      assert.equal(shownValue(root, 'maxModelSteps'), '', 'a stored null shows as unlimited, not as a number')
      assert.equal(prop(inputOf(root, 'maxModelSteps'), 'disabled'), true)
      assert.equal(inputOf(root, 'maxModelSteps').props.placeholder, t('agent.limits.unlimited'))
      assert.equal(prop(unlimitedOf(root, 'maxModelSteps'), 'checked'), true)
      assert.equal(prop(unlimitedOf(root, 'maxBusinessReads'), 'checked'), false)
      for (const key of RUN_LIMIT_KEYS) assert.equal(prop(inputOf(root, key), 'ariaDescribedby'), `agent-limit-${key}-hint`)
      const text = textOf(section(root)!)
      for (const key of ['agent.limits.risk', 'agent.limits.scope', 'agent.limits.reads.label', 'agent.limits.steps.label', 'agent.limits.timeout.label'] as const) assert.ok(text.includes(t(key)), key)
      assert.ok(text.includes(t('agent.limits.note', { reads: '60', steps: '32', seconds: '600' })))
      assert.ok(text.includes(t('agent.limits.current', { reads: t('agent.limits.currentReads', { n: '60' }), steps: t('agent.limits.unlimited'), seconds: t('agent.limits.currentTimeout', { n: '600' }) })))
      assert.equal(service.puts.length, 0, 'loading never writes')
    } finally {
      service.restore()
    }
  })

  it('never saves by itself: editing only changes the draft until "Save limits", which sends all three limits plus unchanged channels/default', async () => {
    const service = fakeService(limitsOf())
    try {
      const root = await mountPage()
      await until(() => section(root) !== undefined, 'the limits section')
      const save = (): FNode => buttonOf(root, t('agent.limits.save'))
      assert.equal(prop(save(), 'disabled'), true, 'nothing to save yet')
      await type(root, 'maxBusinessReads', '120')
      await toggleUnlimited(root, 'timeoutSeconds', true)
      assert.equal(service.puts.length, 0, 'a draft edit is not a write')
      assert.ok(textOf(section(root)!).includes(t('agent.limits.unsaved')))
      assert.equal(prop(save(), 'disabled'), false)
      await press(save())
      await until(() => status(root).length === 1, 'the saved notice')
      assert.equal(service.puts.length, 1)
      const body = service.puts[0]!.body!
      assert.deepEqual(body.runLimits, { maxBusinessReads: 120, maxModelSteps: 32, timeoutSeconds: null })
      assert.equal(body.revision, 3)
      assert.deepEqual(body.defaultSelection, SELECTION)
      assert.deepEqual((body.channels as Array<Record<string, unknown>>).map((channel) => channel.id), ['c1', 'c2'])
      for (const channel of body.channels as Array<Record<string, unknown>>) for (const forbidden of ['apiKey', 'hasKey', 'maskedKey']) assert.equal(forbidden in channel, false, forbidden)
      assert.ok(status(root)[0]!.includes(t('agent.limits.saved')))
      // Persisted values are shown after the save, including null.
      assert.equal(shownValue(root, 'maxBusinessReads'), '120')
      assert.equal(shownValue(root, 'timeoutSeconds'), '')
      assert.equal(prop(unlimitedOf(root, 'timeoutSeconds'), 'checked'), true)
      assert.equal(prop(save(), 'disabled'), true)
      assert.equal(textOf(section(root)!).includes(t('agent.limits.unsaved')), false)
      assert.deepEqual(service.calls.map((call) => `${call.method} ${call.url}`), ['GET /api/agent/settings', 'PUT /api/agent/settings'])
    } finally {
      service.restore()
    }
  })

  it('refuses zero, fractions, empty and out-of-range values with feedback and no request; Unlimited makes the field valid', async () => {
    const service = fakeService(limitsOf())
    try {
      const root = await mountPage()
      await until(() => section(root) !== undefined, 'the limits section')
      const save = (): FNode => buttonOf(root, t('agent.limits.save'))
      for (const [key, bad] of [['maxBusinessReads', '0'], ['maxModelSteps', '1.5'], ['timeoutSeconds', ''], ['maxBusinessReads', '10001'], ['maxModelSteps', '1001'], ['timeoutSeconds', '86401']] as const) {
        await type(root, key, bad)
        assert.equal(prop(save(), 'disabled'), true, `${key}=${bad}`)
        assert.equal(alerts(root).length, 1, `${key}=${bad}`)
        assert.equal(prop(inputOf(root, key), 'ariaInvalid'), 'true')
        await type(root, key, String(RUN_LIMIT_BOUNDS[key].min))
        await type(root, key, key === 'maxBusinessReads' ? '60' : key === 'maxModelSteps' ? '32' : '600')
      }
      await type(root, 'timeoutSeconds', 'x')
      assert.ok(alerts(root)[0]!.includes(t('agent.limits.timeout.label')), 'the message names the offending field')
      await toggleUnlimited(root, 'timeoutSeconds', true)
      assert.equal(alerts(root).length, 0, 'an unlimited field is valid whatever was typed')
      assert.equal(prop(save(), 'disabled'), false)
      assert.equal(service.puts.length, 0)
    } finally {
      service.restore()
    }
  })

  it('"Restore defaults" only fills the draft; nothing is written until the explicit save', async () => {
    const service = fakeService(limitsOf({ maxBusinessReads: 5, maxModelSteps: null, timeoutSeconds: 90 }))
    try {
      const root = await mountPage()
      await until(() => section(root) !== undefined, 'the limits section')
      await press(buttonOf(root, t('agent.limits.restore')))
      assert.equal(shownValue(root, 'maxBusinessReads'), '60')
      assert.equal(shownValue(root, 'maxModelSteps'), '32')
      assert.equal(shownValue(root, 'timeoutSeconds'), '600')
      assert.equal(service.puts.length, 0)
      await press(buttonOf(root, t('agent.limits.save')))
      await until(() => service.puts.length === 1, 'the explicit save')
      assert.deepEqual(service.puts[0]!.body!.runLimits, limitsOf())
    } finally {
      service.restore()
    }
  })

  it('channel and default writes omit runLimits (stored limits preserved) and keep an unsaved limits draft; Reload then restores the stored values', async () => {
    const service = fakeService(limitsOf({ maxBusinessReads: 200, timeoutSeconds: null }))
    try {
      const root = await mountPage()
      await until(() => section(root) !== undefined, 'the limits section')
      await type(root, 'maxBusinessReads', '77')
      const channelSwitch = all(root).find((el) => el.tag === 'input' && prop(el, 'ariaLabel') === `${t('agent.channel.toggle')}: Beta`)!
      ;(channelSwitch.props.onChange as (event: { target: { checked: boolean } }) => void)({ target: { checked: false } })
      await until(() => service.puts.length === 1, 'the channel write')
      await until(() => prop(all(root).find((el) => el.tag === 'input' && prop(el, 'ariaLabel') === `${t('agent.channel.toggle')}: Beta`)!, 'checked') === false, 'the channel saved')
      assert.equal('runLimits' in service.puts[0]!.body!, false)
      assert.deepEqual(service.state.runLimits, limitsOf({ maxBusinessReads: 200, timeoutSeconds: null }), 'stored limits untouched')
      assert.equal(shownValue(root, 'maxBusinessReads'), '77', 'the unsaved draft survives an unrelated write')
      await press(buttonOf(root, t('agent.default.clear')))
      await until(() => service.puts.length === 2, 'the default write')
      assert.equal('runLimits' in service.puts[1]!.body!, false)
      assert.equal(service.puts[1]!.body!.defaultSelection, null)
      assert.equal(shownValue(root, 'maxBusinessReads'), '77')
      await until(() => status(root).length === 0 && textOf(section(root)!).includes(t('agent.limits.unsaved')), 'the dirty tag')
      await press(buttonOf(root, t('agent.action.reload')))
      await until(() => shownValue(root, 'maxBusinessReads') === '200', 'the reload')
      assert.equal(textOf(section(root)!).includes(t('agent.limits.unsaved')), false)
      assert.equal(shownValue(root, 'timeoutSeconds'), '')
      assert.ok(service.calls.every((call) => call.url === '/api/agent/settings'), 'no model/test/chat endpoint was called')
    } finally {
      service.restore()
    }
  })

  it('a clean limits section follows an unrelated save to the new revision, and a later limits save sends the new revision and the saved default', async () => {
    const service = fakeService(limitsOf())
    try {
      const root = await mountPage()
      await until(() => section(root) !== undefined, 'the limits section')
      await press(buttonOf(root, t('agent.default.clear')))
      await until(() => service.puts.length === 1, 'the default write')
      await until(() => service.state.revision === 4 && prop(buttonOf(root, t('agent.default.clear')), 'disabled') === true, 'the new revision')
      await type(root, 'maxModelSteps', '64')
      await press(buttonOf(root, t('agent.limits.save')))
      await until(() => service.puts.length === 2, 'the limits write')
      assert.equal(service.puts[1]!.body!.revision, 4)
      assert.equal(service.puts[1]!.body!.defaultSelection, null)
      assert.deepEqual(service.puts[1]!.body!.runLimits, limitsOf({ maxModelSteps: 64 }))
    } finally {
      service.restore()
    }
  })

  it('a revision conflict shows the save error and the fresh stored limits instead of merging the draft', async () => {
    const service = fakeService(limitsOf())
    try {
      const root = await mountPage()
      await until(() => section(root) !== undefined, 'the limits section')
      await type(root, 'maxBusinessReads', '999')
      service.failNextWithConflict({ maxBusinessReads: 10, maxModelSteps: null, timeoutSeconds: 30 })
      await press(buttonOf(root, t('agent.limits.save')))
      await until(() => alerts(root).length === 1 && shownValue(root, 'maxBusinessReads') === '10', 'the conflict state')
      assert.ok(alerts(root)[0]!.includes('The settings changed elsewhere.'))
      assert.equal(shownValue(root, 'maxModelSteps'), '')
      assert.equal(shownValue(root, 'timeoutSeconds'), '30')
      assert.equal(prop(unlimitedOf(root, 'maxModelSteps'), 'checked'), true)
      assert.equal(service.puts.length, 1, 'never retried automatically')
      assert.equal(prop(buttonOf(root, t('agent.limits.save')), 'disabled'), true)
    } finally {
      service.restore()
    }
  })

  it('a legacy service without runLimits shows 60 / 32 / 600 and unrelated writes still omit the field', async () => {
    const service = fakeService(undefined)
    try {
      const root = await mountPage()
      await until(() => section(root) !== undefined, 'the limits section')
      assert.deepEqual([shownValue(root, 'maxBusinessReads'), shownValue(root, 'maxModelSteps'), shownValue(root, 'timeoutSeconds')], ['60', '32', '600'])
      await press(buttonOf(root, t('agent.default.clear')))
      await until(() => service.puts.length === 1, 'the default write')
      assert.equal('runLimits' in service.puts[0]!.body!, false)
    } finally {
      service.restore()
    }
  })

  it('a malformed runLimits response is an unavailable-settings error, never silent defaults', async () => {
    const service = fakeService({ maxBusinessReads: 60, maxModelSteps: 32 })
    try {
      const root = await mountPage()
      await until(() => all(root).some((el) => el.props.role === 'alert' && textOf(el).includes(t('agent.settings.unavailable'))), 'the load error')
      assert.equal(section(root), undefined)
      assert.equal(service.puts.length, 0)
    } finally {
      service.restore()
    }
  })
})

describe('run limits source constraints', () => {
  it('keeps limits out of browser storage and out of channel/default write paths', () => {
    for (const name of ['AgentRunLimits.vue', 'useAgentRunLimits.ts', 'agentRunLimits.ts', 'AgentSettingsView.vue']) assert.doesNotMatch(src(name), /localStorage|sessionStorage|indexedDB/, name)
    const view = src('AgentSettingsView.vue')
    assert.match(view, /<AgentRunLimits/)
    // The channel/default writer builds its body without runLimits; only the limits composable adds them.
    assert.match(view, /return buildSettingsWrite\(current\.revision, next, defaultSelection\)/)
    assert.doesNotMatch(view, /runLimits:/)
  })
})
