// Single-admin login (docs/admin-login.md): contract client, safe redirect, shared session state, router gate, 401 handling
// for the ERP adapter, the real LoginView / SessionControl / App.vue components on a plain-object host.
// Offline only: every fetch is an injected stub with synthetic values. It proves no visual layout and no real backend.
import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { createPinia } from 'pinia'
import { createRenderer, defineComponent, h, type Component } from 'vue'
import { createMemoryHistory, createRouter, type Router, type RouteRecordRaw } from 'vue-router'
import { NAVIGATION, isNavSubgroup } from '../src/config/navigation'
import {
  bindWorkbenchApp,
  installPostAuthGuard,
  resetWorkbenchForTests,
  setWorkbenchBootLoaderForTests,
} from '../src/plugins/workbench'
import * as realWorkbenchCore from '../src/plugins/workbenchCore'
import { AuthRequestError, fetchAuthSession, loginAdmin, logoutAdmin, parseAuthSession } from '../src/api/auth'
import { ApiError, getBlob, getJson, LOGIN_REQUIRED } from '../src/api/http'
import { onSessionExpired, reportUnauthorized } from '../src/auth/authEvents'
import { installAuthGuard, routeComponent, targetAfterLogin } from '../src/auth/guard'
import { afterLoginPath, redirectQueryFor, safeRedirectPath } from '../src/auth/redirect'
import {
  authState,
  ensureSession,
  hasRunningWork,
  isAuthenticated,
  logout,
  refreshSession,
  registerRunningWork,
  resetAuthStateForTests,
  setSession,
  stopRunningWork,
} from '../src/auth/session'
import { enAuth, zhCNAuth } from '../src/i18n/auth'
import App from '../src/App.vue'
import LoginView from '../src/views/auth/LoginView.vue'
import SessionControl from '../src/components/auth/SessionControl.vue'

// ---------------------------------------------------------------- fetch stub (records init; honours abort)
interface Call {
  url: string
  method: string
  body: unknown
  credentials: string | undefined
}
type Handler = (call: Call) => Response | Promise<Response>
let calls: Call[] = []
let original: typeof fetch | null = null
function stub(handler: Handler): void {
  original ??= globalThis.fetch
  calls = []
  globalThis.fetch = ((input: unknown, init?: RequestInit) => {
    const call: Call = {
      url: String(input),
      method: init?.method ?? 'GET',
      body: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
      credentials: init?.credentials,
    }
    calls.push(call)
    return new Promise<Response>((resolve, reject) => {
      const signal = init?.signal
      const abort = (): void => reject(new DOMException('Aborted', 'AbortError'))
      if (signal?.aborted) return abort()
      signal?.addEventListener('abort', abort, { once: true })
      Promise.resolve(handler(call)).then(resolve, reject)
    })
  }) as typeof fetch
}
const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const flush = async (): Promise<void> => {
  for (let i = 0; i < 6; i += 1) await new Promise((resolve) => setTimeout(resolve, 0))
}

const FUTURE = '2099-01-01T00:00:00Z'
const signedOut = { configured: true, authenticated: false, username: null, expiresAt: null }
const signedIn = (expiresAt: string | null = FUTURE) => ({ configured: true, authenticated: true, username: 'syn-admin', expiresAt })
const notConfigured = { configured: false, authenticated: false, username: null, expiresAt: null }
const SYN_PASSWORD = 'syn-pass-123'

const cleanups: (() => void)[] = []
beforeEach(() => {
  resetAuthStateForTests()
})
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup()
  if (original) globalThis.fetch = original
  resetAuthStateForTests()
  resetWorkbenchForTests()
})

// ---------------------------------------------------------------- plain-object component host (no DOM)
interface FNode {
  tag: string
  props: Record<string, unknown>
  text: string
  parent: FNode | null
  children: FNode[]
  style: Record<string, string>
  value: string
  addEventListener: () => void
  removeEventListener: () => void
  focus: () => void
  focused: number
  querySelector: () => null
  /** v-model's update hook asks for the root node (DOM focus check); a plain object is never the active element. */
  getRootNode: () => object
}
// v-model's update hook tests `rootNode instanceof Document || ShadowRoot`; Node has neither, so give it inert classes.
const domGlobals = globalThis as unknown as Record<string, unknown>
domGlobals.Document ??= class SynDocument {}
domGlobals.ShadowRoot ??= class SynShadowRoot {}
const noop = (): void => {}
const fnode = (tag: string, text = ''): FNode => {
  const node: FNode = { tag, props: {}, text, parent: null, children: [], style: {}, value: '', addEventListener: noop, removeEventListener: noop, focus: () => { node.focused += 1 }, focused: 0, querySelector: () => null, getRootNode: () => ({}) }
  return node
}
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
    const node = fnode('#static', content)
    insertNode(node, parent, anchor)
    return [node, node]
  },
  remove: (el) => {
    if (el.parent) el.parent.children.splice(el.parent.children.indexOf(el), 1)
    el.parent = null
  },
  setScopeId: () => {},
})
const all = (root: FNode): FNode[] => [root, ...root.children.flatMap(all)]
const byAuth = (root: FNode, id: string): FNode | undefined => all(root).find((el) => el.props['data-auth'] === id)
const textOf = (el: FNode): string => (el.tag === '#text' || el.tag === '#static' ? el.text : el.children.map(textOf).join(''))
const fakeEvent = { preventDefault: noop, stopPropagation: noop }
const typeInto = (el: FNode | undefined, value: string): void => {
  assert.ok(el, 'input exists')
  el.value = value
  ;(el.props['onUpdate:modelValue'] as (v: string) => void)(value)
}
const submitForm = (root: FNode): void => (byAuth(root, 'login-form')!.props.onSubmit as (e: unknown) => void)(fakeEvent)
const fieldsetOf = (root: FNode): FNode => all(byAuth(root, 'login-form')!).find((el) => el.tag === 'fieldset')!

const Blank = defineComponent({ name: 'SynBlank', render: () => h('div', { 'data-probe': 'business' }, 'business') })
function testRoutes(login: Component = LoginView): RouteRecordRaw[] {
  return [
    { path: '/login', name: 'login', component: login, meta: { public: true } },
    { path: '/overview', name: 'overview', component: Blank },
    { path: '/sales', name: 'sales', component: Blank },
    { path: '/agent/business', name: 'business-agent', component: Blank, meta: { standalone: true } },
  ]
}
function guardedRouter(login?: Component): Router {
  const router = createRouter({ history: createMemoryHistory(), routes: testRoutes(login) })
  cleanups.push(installAuthGuard(router))
  return router
}
function mountWith(component: Component, router: Router, props: Record<string, unknown> = {}): FNode {
  const root = fnode('root')
  const app = host.createApp(defineComponent({ render: () => h(component, props) }))
  app.use(router)
  app.config.warnHandler = () => {}
  app.mount(root)
  cleanups.push(() => app.unmount())
  return root
}

// ================================================================ contract client
describe('api/auth: fixed /api/auth contract', () => {
  it('parses the session strictly', () => {
    assert.deepEqual(parseAuthSession(signedIn()), signedIn())
    assert.deepEqual(parseAuthSession(signedOut), signedOut)
    assert.throws(() => parseAuthSession({ configured: true, authenticated: false, expiresAt: null }), /username/)
    assert.throws(() => parseAuthSession({ ...signedIn(), expiresAt: 'not-a-date' }), /expiresAt/)
    assert.throws(() => parseAuthSession({ ...signedIn(), username: null }))
    assert.throws(() => parseAuthSession({ ...signedIn(), configured: false }))
    assert.throws(() => parseAuthSession({ ...signedOut, authenticated: 'yes' }))
  })

  it('GET /session is same-origin with the cookie; any non-200 or bad shape fails closed', async () => {
    stub(() => json(signedIn()))
    assert.deepEqual(await fetchAuthSession(new AbortController().signal), signedIn())
    assert.equal(calls[0]!.url, '/api/auth/session')
    assert.equal(calls[0]!.credentials, 'same-origin')
    const cases: [() => Response, string][] = [
      [() => json({}, 500), 'unavailable'],
      [() => json({}, 401), 'unavailable'],
      [() => json({ nope: 1 }), 'invalidResponse'],
      [() => new Response('<html>', { status: 200 }), 'invalidResponse'],
    ]
    for (const [response, failure] of cases) {
      stub(response)
      await assert.rejects(fetchAuthSession(new AbortController().signal), (error: unknown) => error instanceof AuthRequestError && error.failure === failure)
    }
    stub(() => Promise.reject(new TypeError('offline')))
    await assert.rejects(fetchAuthSession(new AbortController().signal), (error: unknown) => error instanceof AuthRequestError && error.failure === 'network')
  })

  it('POST /login sends the JSON credentials only in the body and maps 401 / 429 / 503 codes', async () => {
    stub(() => json(signedIn()))
    assert.deepEqual(await loginAdmin('syn-admin', SYN_PASSWORD, new AbortController().signal), signedIn())
    assert.equal(calls[0]!.method, 'POST')
    assert.equal(calls[0]!.url, '/api/auth/login', 'nothing in the URL')
    assert.deepEqual(calls[0]!.body, { username: 'syn-admin', password: SYN_PASSWORD })
    const cases: [() => Response, string][] = [
      [() => json({ code: 'invalidCredentials', message: '账号或密码错误' }, 401), 'invalidCredentials'],
      [() => json({ message: 'slow down' }, 429), 'throttled'],
      [() => json({ code: 'adminNotConfigured', message: '管理员账号尚未初始化，请在本机初始化。' }, 503), 'notConfigured'],
      [() => json({ message: 'gateway' }, 503), 'unavailable'],
      [() => json({}, 500), 'unavailable'],
      [() => json(signedOut), 'invalidResponse'],
    ]
    for (const [response, failure] of cases) {
      stub(response)
      await assert.rejects(loginAdmin('syn-admin', SYN_PASSWORD, new AbortController().signal), (error: unknown) => error instanceof AuthRequestError && error.failure === failure, failure)
    }
  })

  it('POST /logout accepts {ok:true} and an already-gone cookie (401); other answers fail', async () => {
    stub(() => json({ ok: true }))
    await logoutAdmin(new AbortController().signal)
    assert.equal(calls[0]!.url, '/api/auth/logout')
    assert.equal(calls[0]!.method, 'POST')
    stub(() => json({ code: 'loginRequired', message: '请先登录' }, 401))
    await logoutAdmin(new AbortController().signal)
    stub(() => json({}, 500))
    await assert.rejects(logoutAdmin(new AbortController().signal), AuthRequestError)
    stub(() => json({ ok: false }))
    await assert.rejects(logoutAdmin(new AbortController().signal), AuthRequestError)
  })
})

// ================================================================ safe redirect
describe('auth/redirect: same-app relative targets only', () => {
  it('keeps in-app paths with query and hash', () => {
    assert.equal(safeRedirectPath('/sales'), '/sales')
    assert.equal(safeRedirectPath('/agent/business'), '/agent/business')
    assert.equal(safeRedirectPath('/advertising/campaigns?market=SYN&x=1#top'), '/advertising/campaigns?market=SYN&x=1#top')
    assert.equal(safeRedirectPath(['/sales', '/x']), '/sales')
  })
  it('rejects external, scheme, encoded, backslash, control and login-loop targets', () => {
    const bad: unknown[] = [
      '//evil.example', '///evil.example', '/\\evil.example', '\\\\evil.example', 'https://evil.example', 'javascript:alert(1)',
      '/%2F%2Fevil.example', '/%2f%5cevil.example', '%2F%2Fevil.example', '/%252F%252Fevil.example', '/%5Cevil', '/%0d%0aSet-Cookie',
      '/\nx', '/login', '/LOGIN', '/login?redirect=/sales', '/login/', '/%6Cogin', 'sales', '', null, undefined, 42, {}, '/%E0%A4%A',
      `/${'a'.repeat(3000)}`, '/javascript:alert(1)', '/%6A%61vascript:alert(1)',
    ]
    for (const value of bad) {
      assert.equal(safeRedirectPath(value), null, String(value))
      assert.equal(afterLoginPath(value), '/overview', String(value))
    }
  })
  it('carries only safe, non-root targets to /login', () => {
    assert.deepEqual(redirectQueryFor('/sales?x=1'), { redirect: '/sales?x=1' })
    assert.deepEqual(redirectQueryFor('/'), {})
    assert.deepEqual(redirectQueryFor('/login?redirect=/x'), {})
  })
})

// ================================================================ shared session state
describe('auth/session: one check, explicit refresh, local expiry', () => {
  it('checks GET /session once and shares concurrent calls', async () => {
    stub(() => json(signedIn()))
    const [a, b] = await Promise.all([ensureSession(), ensureSession()])
    await ensureSession()
    assert.equal(calls.length, 1)
    assert.deepEqual(a, b)
    assert.equal(authState.authenticated, true)
    await refreshSession()
    assert.equal(calls.length, 2, 'only an explicit refresh asks again')
  })
  it('a failed check stays failed (fail closed) until an explicit refresh', async () => {
    stub(() => json({}, 502))
    await assert.rejects(ensureSession())
    await assert.rejects(ensureSession())
    assert.equal(calls.length, 1)
    assert.equal(authState.status, 'error')
    assert.equal(authState.checkFailure, 'unavailable')
    assert.equal(isAuthenticated(), false)
    stub(() => json(signedIn()))
    await refreshSession()
    assert.equal(isAuthenticated(), true)
  })
  it('a locally elapsed expiresAt signs out on the next check, without polling', () => {
    setSession(signedIn('2026-01-01T12:00:00Z'))
    assert.equal(isAuthenticated(Date.parse('2026-01-01T11:59:59Z')), true)
    assert.equal(isAuthenticated(Date.parse('2026-01-01T12:00:00Z')), false)
    assert.equal(authState.authenticated, false)
    assert.equal(authState.session?.configured, true, 'the login form stays usable')
  })
  it('logout signs out only after the server confirmed; a failure keeps the login', async () => {
    setSession(signedIn())
    stub(() => json({}, 500))
    await assert.rejects(logout())
    assert.equal(authState.authenticated, true)
    stub(() => json({ ok: true }))
    await logout()
    assert.equal(authState.authenticated, false)
    assert.equal(authState.session?.username, null)
  })
  it('running work is stopped through its own stop function before logout', async () => {
    let running = true
    const order: string[] = []
    cleanups.push(registerRunningWork({ isRunning: () => running, stop: async () => { order.push('stop'); running = false } }))
    assert.equal(hasRunningWork(), true)
    await stopRunningWork()
    await stopRunningWork()
    assert.deepEqual(order, ['stop'], 'stopped once, no retry')
    assert.equal(hasRunningWork(), false)
  })
})

// ================================================================ 401 integration (ERP adapter)
describe('401 from protected APIs ends the shared session (no loop)', () => {
  it('reports only loginRequired or a code-less 401', () => {
    let fired = 0
    cleanups.push(onSessionExpired(() => { fired += 1 }))
    assert.equal(reportUnauthorized(401, { code: 'loginRequired', message: '请先登录' }), true)
    assert.equal(reportUnauthorized(401, null), true)
    assert.equal(reportUnauthorized(401, { code: 'somethingElse' }), false)
    assert.equal(reportUnauthorized(403, { code: 'loginRequired' }), false)
    assert.equal(fired, 2)
  })
  it('the shared HTTP adapter (JSON and blob) reports it and tags the error; no retry', async () => {
    let fired = 0
    cleanups.push(onSessionExpired(() => { fired += 1 }))
    stub(() => json({ code: 'loginRequired', message: '请先登录' }, 401))
    await assert.rejects(getJson('/sales/x', { signal: new AbortController().signal }, (raw) => raw), (error: unknown) => error instanceof ApiError && error.status === 401 && error.code === LOGIN_REQUIRED)
    await assert.rejects(getBlob('/sales/export', { signal: new AbortController().signal }), (error: unknown) => error instanceof ApiError && error.code === LOGIN_REQUIRED)
    assert.equal(calls.length, 2, 'one request each')
    assert.equal(fired, 2)
  })
  it('a wrong password (auth 401) never triggers the global expiry', async () => {
    let fired = 0
    cleanups.push(onSessionExpired(() => { fired += 1 }))
    stub(() => json({ code: 'invalidCredentials', message: '账号或密码错误' }, 401))
    await assert.rejects(loginAdmin('syn-admin', 'wrong', new AbortController().signal))
    assert.equal(fired, 0)
  })
})

// ================================================================ router gate
describe('auth/guard: every route except /login needs the login', () => {
  const targets: [string, string][] = [['/sales', '/sales'], ['/agent/business', '/agent/business'], ['/overview?x=1', '/overview?x=1']]
  for (const [path, redirect] of targets) {
    it(`signed out: ${path} -> /login?redirect=${redirect}`, async () => {
      stub(() => json(signedOut))
      const router = guardedRouter(Blank)
      await router.push(path)
      assert.equal(router.currentRoute.value.name, 'login')
      assert.equal(router.currentRoute.value.query.redirect, redirect)
    })
  }
  it('the check runs once for many navigations; query flags are no bypass', async () => {
    stub(() => json(signedOut))
    const router = guardedRouter(Blank)
    await router.push('/sales?authenticated=true&token=x')
    await router.push('/agent/business')
    await router.push('/overview')
    assert.equal(router.currentRoute.value.name, 'login')
    assert.equal(calls.length, 1)
  })
  it('a failed check fails closed to /login (which shows the reason)', async () => {
    stub(() => Promise.reject(new TypeError('offline')))
    const router = guardedRouter(Blank)
    await router.push('/agent/business')
    assert.equal(router.currentRoute.value.name, 'login')
    assert.equal(authState.checkFailure, 'network')
  })
  it('signed in: protected routes open; /login returns to the safe target or overview', async () => {
    stub(() => json(signedIn()))
    const router = guardedRouter(Blank)
    await router.push('/agent/business')
    assert.equal(router.currentRoute.value.name, 'business-agent')
    await router.push('/login?redirect=/sales')
    assert.equal(router.currentRoute.value.fullPath, '/sales')
    await router.push('/login?redirect=%2F%2Fevil.example')
    assert.equal(router.currentRoute.value.fullPath, '/overview')
    await router.push('/agent/business')
    await router.push('/login?redirect=/Login')
    assert.equal(router.currentRoute.value.fullPath, '/overview')
    assert.equal(targetAfterLogin(router, '/LOGIN/'), '/overview')
  })
  it('a locally expired session is sent to /login on the next navigation', async () => {
    stub(() => json(signedIn()))
    const router = guardedRouter(Blank)
    await router.push('/sales')
    setSession(signedIn('2000-01-01T00:00:00Z'))
    await router.push('/agent/business')
    assert.equal(router.currentRoute.value.name, 'login')
    assert.equal(router.currentRoute.value.query.redirect, '/agent/business')
    assert.equal(calls.length, 1)
  })
  it('a 401 signs out and replaces the current route once; on /login it is a no-op', async () => {
    stub(() => json(signedIn()))
    const router = guardedRouter(Blank)
    await router.push('/agent/business')
    reportUnauthorized(401, { code: 'loginRequired' })
    reportUnauthorized(401, { code: 'loginRequired' })
    assert.equal(authState.authenticated, false, 'signed out synchronously (UI unmounts at once)')
    await flush()
    assert.equal(router.currentRoute.value.name, 'login')
    assert.equal(router.currentRoute.value.query.redirect, '/agent/business')
    reportUnauthorized(401, null)
    await flush()
    assert.equal(router.currentRoute.value.fullPath, '/login?redirect=/agent/business')
    assert.equal(calls.length, 1, 'no session re-check loop')
  })
})

// ================================================================ LoginView (real component)
async function openLogin(session: unknown, path = '/login?redirect=/agent/business'): Promise<{ root: FNode; router: Router }> {
  stub(() => json(session))
  const router = guardedRouter()
  await router.push(path)
  const root = mountWith(LoginView, router)
  await flush()
  return { root, router }
}
function fill(root: FNode, username: string, password: string): void {
  typeInto(byAuth(root, 'username'), username)
  typeInto(byAuth(root, 'password'), password)
}

describe('LoginView', () => {
  it('renders the brand, accessible inputs and the show/hide control; no default credentials', async () => {
    const { root } = await openLogin(signedOut)
    const page = textOf(root)
    assert.match(page, /观己 · 无界/)
    assert.match(page, /工作台与 Agent 统一登录/)
    const user = byAuth(root, 'username')!
    const pass = byAuth(root, 'password')!
    assert.equal(user.props.autocomplete, 'username')
    assert.equal(pass.props.autocomplete, 'current-password')
    assert.equal(pass.props.type, 'password')
    assert.ok(user.focused > 0, 'the account field gets focus')
    const toggle = byAuth(root, 'toggle-password')!
    assert.equal(toggle.props.type, 'button')
    assert.equal(toggle.props['aria-pressed'], 'false')
    assert.equal(toggle.props['aria-label'], '显示密码')
    ;(toggle.props.onClick as () => void)()
    await flush()
    assert.equal(byAuth(root, 'password')!.props.type, 'text')
    assert.equal(byAuth(root, 'toggle-password')!.props['aria-pressed'], 'true')
    assert.equal(byAuth(root, 'toggle-password')!.props['aria-label'], '隐藏密码')
    assert.doesNotMatch(page, /默认密码|注册|admin123/)
    assert.equal(fieldsetOf(root).props.disabled, false)
  })

  it('empty fields are validated locally without a request', async () => {
    const { root } = await openLogin(signedOut)
    const before = calls.length
    submitForm(root)
    await flush()
    assert.match(textOf(byAuth(root, 'error')!), /请输入账号/)
    assert.equal(byAuth(root, 'username')!.props['aria-invalid'], 'true')
    typeInto(byAuth(root, 'username'), 'syn-admin')
    submitForm(root)
    await flush()
    assert.match(textOf(byAuth(root, 'error')!), /请输入密码/)
    assert.equal(calls.length, before)
  })

  it('wrong password: local error, password cleared and focused, no redirect, no global expiry', async () => {
    const { root, router } = await openLogin(signedOut)
    stub(() => json({ code: 'invalidCredentials', message: '账号或密码错误' }, 401))
    fill(root, 'syn-admin', SYN_PASSWORD)
    submitForm(root)
    await flush()
    assert.match(textOf(byAuth(root, 'error')!), /账号或密码错误/)
    assert.equal(byAuth(root, 'password')!.value, '', 'v-model cleared the password field')
    assert.equal(byAuth(root, 'password')!.props['aria-invalid'], 'true')
    assert.ok(byAuth(root, 'password')!.focused > 0)
    assert.equal(router.currentRoute.value.name, 'login')
    assert.equal(authState.status, 'ready')
  })

  const failures: [() => Response | Promise<Response>, RegExp][] = [
    [() => json({ message: 'slow' }, 429), /尝试次数过多/],
    [() => json({}, 502), /登录服务暂时不可用/],
    [() => Promise.reject(new TypeError('offline')), /无法连接服务器/],
    [() => json({ configured: true }), /无法识别/],
  ]
  for (const [response, message] of failures) {
    it(`shows a clear error: ${String(message)}`, async () => {
      const { root, router } = await openLogin(signedOut)
      stub(response)
      fill(root, 'syn-admin', SYN_PASSWORD)
      submitForm(root)
      await flush()
      assert.match(textOf(byAuth(root, 'error')!), message)
      assert.equal(router.currentRoute.value.name, 'login')
      assert.equal(authState.authenticated, false)
    })
  }

  it('pending: the submit is disabled and a second Enter sends nothing', async () => {
    const { root } = await openLogin(signedOut)
    let release: (r: Response) => void = noop
    stub(() => new Promise<Response>((resolve) => { release = resolve }))
    fill(root, 'syn-admin', SYN_PASSWORD)
    submitForm(root)
    submitForm(root)
    await flush()
    const button = byAuth(root, 'submit')!
    assert.equal(button.props.disabled, true)
    assert.equal(button.props['aria-busy'], 'true')
    assert.match(textOf(button), /正在登录/)
    assert.equal(calls.length, 1)
    release(json({ code: 'invalidCredentials' }, 401))
    await flush()
    assert.equal(byAuth(root, 'submit')!.props.disabled, false)
  })

  it('success: shared session set, password cleared, routed to the safe target; secrets never in URL or state', async () => {
    const { root, router } = await openLogin(signedOut, '/login?redirect=/agent/business')
    stub(() => json(signedIn()))
    fill(root, '  syn-admin  ', SYN_PASSWORD)
    submitForm(root)
    await flush()
    assert.deepEqual(calls[0]!.body, { username: 'syn-admin', password: SYN_PASSWORD })
    assert.equal(authState.authenticated, true)
    assert.equal(authState.session?.username, 'syn-admin')
    assert.equal(router.currentRoute.value.fullPath, '/agent/business')
    assert.doesNotMatch(router.currentRoute.value.fullPath, /syn-pass/)
    assert.doesNotMatch(JSON.stringify(authState), /syn-pass/, 'the password is not kept in shared state')
    // the same login serves the ERP routes without a second sign-in
    await router.push('/sales')
    assert.equal(router.currentRoute.value.name, 'sales')
    assert.equal(calls.length, 1)
  })

  it('a malicious redirect falls back to overview after login', async () => {
    const { root, router } = await openLogin(signedOut, '/login?redirect=https%3A%2F%2Fevil.example')
    stub(() => json(signedIn()))
    fill(root, 'syn-admin', SYN_PASSWORD)
    submitForm(root)
    await flush()
    assert.equal(router.currentRoute.value.fullPath, '/overview')
  })

  it('not configured: explicit local-initialization notice, the whole form disabled, no request on submit', async () => {
    const { root } = await openLogin(notConfigured)
    assert.match(textOf(byAuth(root, 'not-configured')!), /管理员账号尚未初始化，请在本机初始化/)
    assert.equal(fieldsetOf(root).props.disabled, true)
    const before = calls.length
    fill(root, 'syn-admin', SYN_PASSWORD)
    submitForm(root)
    await flush()
    assert.equal(calls.length, before)
  })

  it('a 503 adminNotConfigured on login switches to the same disabled notice', async () => {
    const { root } = await openLogin(signedOut)
    stub(() => json({ code: 'adminNotConfigured', message: '管理员账号尚未初始化，请在本机初始化。' }, 503))
    fill(root, 'syn-admin', SYN_PASSWORD)
    submitForm(root)
    await flush()
    assert.ok(byAuth(root, 'not-configured'))
    assert.equal(fieldsetOf(root).props.disabled, true)
  })

  it('a failed status check is shown with a retry (form disabled); retry signed in -> leaves to the target', async () => {
    stub(() => Promise.reject(new TypeError('offline')))
    const router = guardedRouter()
    await router.push('/agent/business')
    assert.equal(router.currentRoute.value.fullPath, '/login?redirect=/agent/business')
    const root = mountWith(LoginView, router)
    await flush()
    assert.match(textOf(byAuth(root, 'check-failed')!), /无法确认登录状态[\s\S]*无法连接服务器/)
    assert.equal(fieldsetOf(root).props.disabled, true)
    stub(() => json({}, 500))
    ;(byAuth(root, 'retry')!.props.onClick as () => void)()
    await flush()
    assert.ok(byAuth(root, 'check-failed'), 'still visible after a failed retry')
    stub(() => json(signedIn()))
    ;(byAuth(root, 'retry')!.props.onClick as () => void)()
    await flush()
    assert.equal(router.currentRoute.value.fullPath, '/agent/business')
  })
})

// ================================================================ SessionControl and App.vue gating
describe('SessionControl (ERP top bar and Agent header)', () => {
  it('shows the account; logout success routes to /login and clears the session', async () => {
    stub(() => json(signedIn()))
    const router = guardedRouter(Blank)
    await router.push('/agent/business')
    const root = mountWith(SessionControl, router, { variant: 'agent' })
    await flush()
    assert.match(textOf(byAuth(root, 'session-user')!), /syn-admin/)
    stub(() => json({ ok: true }))
    ;(byAuth(root, 'logout')!.props.onClick as () => void)()
    await flush()
    assert.equal(calls[0]!.url, '/api/auth/logout')
    assert.equal(authState.authenticated, false)
    assert.equal(router.currentRoute.value.name, 'login')
    assert.equal(router.currentRoute.value.query.redirect, undefined)
  })
  it('logout failure keeps the login and shows the error', async () => {
    stub(() => json(signedIn()))
    const router = guardedRouter(Blank)
    await router.push('/sales')
    const root = mountWith(SessionControl, router, { variant: 'shell' })
    stub(() => Promise.reject(new TypeError('offline')))
    ;(byAuth(root, 'logout')!.props.onClick as () => void)()
    await flush()
    assert.match(textOf(byAuth(root, 'logout-error')!), /退出失败/)
    assert.equal(authState.authenticated, true)
    assert.equal(router.currentRoute.value.name, 'sales')
  })
})

describe('App.vue renders business screens only when signed in', () => {
  const hasShell = (root: FNode): boolean => all(root).some((el) => String(el.props.class ?? '').split(' ').includes('shell'))
  const hasBusiness = (root: FNode): boolean => all(root).some((el) => el.props['data-probe'] === 'business')
  it('signed out: only the login page renders (no AppShell, no Agent, no business component)', async () => {
    stub(() => json(signedOut))
    const router = guardedRouter()
    await router.push('/agent/business')
    const root = mountWith(App, router)
    await flush()
    assert.ok(byAuth(root, 'login-page'))
    assert.equal(hasBusiness(root), false)
    assert.equal(hasShell(root), false)
  })
  it('signed in on a standalone Agent route, then a 401: the Agent screen unmounts and the login page shows', async () => {
    stub(() => json(signedIn()))
    const router = guardedRouter()
    await router.push('/agent/business')
    const root = mountWith(App, router)
    await flush()
    assert.ok(hasBusiness(root))
    assert.equal(hasShell(root), false, 'standalone: no ERP shell')
    reportUnauthorized(401, { code: 'loginRequired' })
    await flush()
    assert.equal(hasBusiness(root), false)
    assert.ok(byAuth(root, 'login-page'))
  })
})

// ================================================================ source guarantees
const sources = import.meta.glob(['../src/auth/*.ts', '../src/api/auth.ts', '../src/views/auth/*.vue', '../src/components/auth/*.vue', '../src/router/index.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>
describe('no secrets in storage / console, no registration or user management', () => {
  it('auth sources never touch browser storage, cookies or the console', () => {
    const authFiles = Object.entries(sources).filter(([path]) => !path.endsWith('router/index.ts'))
    assert.ok(authFiles.length >= 7)
    for (const [path, text] of authFiles) {
      assert.doesNotMatch(text, /localStorage|sessionStorage|document\.cookie|indexedDB|console\./, path)
      assert.doesNotMatch(text, /signup|sign-up|userGroup|tenant/i, path)
    }
  })
  it('the login route is the single public route and every old route is still defined', () => {
    const router = sources['../src/router/index.ts']!
    assert.equal((router.match(/public: true/g) ?? []).length, 1)
    assert.match(router, /installAuthGuard\(router\)/)
    for (const name of ['overview', 'adv-campaigns', 'sales', 'business-agent', 'not-found', 'operations', 'model-settings', 'data', 'collection']) {
      assert.match(router, new RegExp(`name: '${name}'`), name)
    }
  })
  it('both locale tables have the same keys', () => {
    assert.deepEqual(Object.keys(zhCNAuth).sort(), Object.keys(enAuth).sort())
  })
})

// ================================================================ route code overlap with the auth gate
describe('route code overlap', () => {
  const lazyRouter = (load: () => Promise<Component>): Router => {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/login', name: 'login', component: LoginView, meta: { public: true } },
        { path: '/overview', name: 'overview', component: routeComponent(load) },
      ],
    })
    cleanups.push(installAuthGuard(router))
    return router
  }

  it('keeps a guest/unknown session from downloading the page chunk, then starts it once the answer is signed in', async () => {
    let release!: () => void
    stub((call) => (call.url.endsWith('/api/auth/session')
      ? new Promise<Response>((resolve) => { release = () => resolve(json(signedIn())) })
      : json({ ok: true })))
    let imports = 0
    const router = lazyRouter(() => { imports += 1; return Promise.resolve(Blank) })
    const navigation = router.push('/overview')
    await flush()
    assert.equal(imports, 0, 'an unknown session must not fetch a protected page before the answer')
    assert.deepEqual(calls.map((call) => call.url), ['/api/auth/session'], 'nothing but the session check is sent before the answer')
    release()
    await navigation
    assert.equal(router.currentRoute.value.name, 'overview')
    assert.equal(imports, 1, 'the signed-in answer starts it once, and the route resolution reuses that import')
  })

  it('a signed-out answer redirects to the login page, sends no protected read and downloads no page code', async () => {
    assert.equal(authState.status, 'unknown', 'cold guest: nothing is known before the answer')
    stub(() => json(signedOut))
    let imports = 0
    const router = lazyRouter(() => { imports += 1; return Promise.resolve(Blank) })
    await router.push('/overview')
    assert.equal(router.currentRoute.value.name, 'login')
    assert.equal(imports, 0, 'a guest deep link must not download the protected page it will never see')
    assert.deepEqual(calls.map((call) => call.url), ['/api/auth/session'])
  })

  it('starts nothing for a cached signed-out session, although its status is `ready`', async () => {
    setSession(signedOut) // what apply() records for a signed-out answer, a logout or a 401
    stub(() => json(signedOut))
    let imports = 0
    const router = lazyRouter(() => { imports += 1; return Promise.resolve(Blank) })
    await router.push('/overview')
    assert.equal(authState.status, 'ready')
    assert.equal(router.currentRoute.value.name, 'login')
    assert.equal(imports, 0, '`ready` alone is not a login; only a still authenticated session may start page code')
  })

  it('starts nothing for a locally expired session, although its status is `ready`', async () => {
    setSession(signedIn('2020-01-01T00:00:00Z'))
    stub(() => json(signedIn('2020-01-01T00:00:00Z')))
    let imports = 0
    const router = lazyRouter(() => { imports += 1; return Promise.resolve(Blank) })
    await router.push('/overview')
    assert.equal(authState.status, 'ready')
    assert.equal(isAuthenticated(), false, 'the expiry is applied locally')
    assert.equal(router.currentRoute.value.name, 'login')
    assert.equal(imports, 0, 'an expired session must not download a protected page either')
  })

  it('starts nothing while a refresh re-checks a previously authenticated session', async () => {
    setSession(signedIn()) // the previous answer is still in state and `authenticated` is still true
    let release!: () => void
    stub((call) => (call.url.endsWith('/api/auth/session')
      ? new Promise<Response>((resolve) => { release = () => resolve(json(signedIn())) })
      : json({ ok: true })))
    const recheck = refreshSession()
    assert.equal(authState.status, 'checking')
    assert.equal(isAuthenticated(), true, 'the stale flag is still true during the re-check')
    let imports = 0
    const router = lazyRouter(() => { imports += 1; return Promise.resolve(Blank) })
    const navigation = router.push('/overview')
    await flush()
    assert.equal(imports, 0, 'a re-check must not start page code on the previous answer alone')
    release()
    await recheck
    await navigation
    assert.equal(router.currentRoute.value.name, 'overview')
    assert.equal(imports, 1, 'the confirmed answer starts it once')
  })

  it('starts the page chunk at once for an already known signed-in session, without re-importing it', async () => {
    setSession(signedIn())
    stub(() => json(signedIn()))
    let imports = 0
    const router = lazyRouter(() => { imports += 1; return Promise.resolve(Blank) })
    const navigation = router.push('/overview')
    await flush()
    assert.equal(authState.status, 'ready')
    assert.equal(imports, 1, 'a known session keeps the approved overlap instead of waiting for the guard')
    await navigation
    assert.equal(router.currentRoute.value.name, 'overview')
    assert.equal(imports, 1, 'the started import is reused instead of requested twice')
  })

  it('a failed page-code start is retried by the navigation instead of masking its result', async () => {
    setSession(signedIn())
    stub(() => json(signedIn()))
    let imports = 0
    const router = lazyRouter(() => {
      imports += 1
      return imports === 1 ? Promise.reject(new Error('chunk failed')) : Promise.resolve(Blank)
    })
    await router.push('/overview')
    assert.equal(router.currentRoute.value.name, 'overview')
    assert.equal(imports, 2, 'the rejected start is forgotten and the navigation loads the page again')
  })
})

describe('lazy ERP workbench boot: guest, first login, signed-in default, logout, deep link, Agent and retry', () => {
  const probeScreen = (id: string) => defineComponent({ name: `Probe_${id}`, render: () => h('div', { 'data-probe': 'business', 'data-screen': id }, id) })
  const hasShell = (root: FNode): boolean => all(root).some((el) => String(el.props.class ?? '').split(' ').includes('shell'))
  const activeScreen = (root: FNode): string | null => (all(root).find((el) => el.props['data-probe'] === 'business')?.props['data-screen'] as string | undefined) ?? null

  function createFullTestApp(onRouteLoad?: (name: string) => void) {
    const loadScreen = (name: string) => routeComponent(() => { onRouteLoad?.(name); return Promise.resolve(probeScreen(name)) })
    const coreRoutes: RouteRecordRaw[] = [
      { path: '/', redirect: { name: 'adv-campaigns' } },
      { path: '/login', name: 'login', component: LoginView, meta: { public: true } },
      { path: '/advertising/campaigns', name: 'adv-campaigns', component: loadScreen('adv-campaigns'), meta: { titleKey: 'nav.campaigns', sectionKey: 'nav.group.advertising' } },
      { path: '/overview', name: 'overview', component: loadScreen('overview'), meta: { titleKey: 'overview.title', sectionKey: 'nav.group.overview' } },
      { path: '/sales', name: 'sales', component: loadScreen('sales'), meta: { titleKey: 'nav.sales', sectionKey: 'nav.group.performance' } },
      { path: '/collection', name: 'collection', component: loadScreen('collection'), meta: { titleKey: 'nav.collection', sectionKey: 'nav.group.platform' } },
      { path: '/agent/business', name: 'business-agent', component: loadScreen('business-agent'), meta: { standalone: true } },
    ]
    const seen = new Set(coreRoutes.map((r) => r.name).filter(Boolean))
    for (const group of NAVIGATION) {
      for (const entry of group.entries) {
        const items = isNavSubgroup(entry) ? entry.items : [entry]
        for (const item of items) {
          if (!seen.has(item.routeName)) {
            seen.add(item.routeName)
            coreRoutes.push({ path: `/__nav/${item.routeName}`, name: item.routeName, component: loadScreen(item.routeName) })
          }
        }
      }
    }
    const router = createRouter({ history: createMemoryHistory(), routes: coreRoutes })
    router.onError(() => {})
    cleanups.push(installAuthGuard(router))
    cleanups.push(
      installPostAuthGuard(
        router,
        {
          'adv-campaigns': ['advertising', 'parityAdvertising'],
          overview: ['platform', 'parityOverview', 'overviewWorkspace'],
          sales: ['sales', 'paritySales', 'anomalies'],
          collection: ['collection', 'parityCollection'],
        },
        new Set(['tools-word-repeater', 'not-found']),
      ),
    )
    const root = fnode('root')
    const app = host.createApp(App)
    app.use(createPinia())
    bindWorkbenchApp(app)
    app.use(router)
    app.config.warnHandler = () => {}
    app.mount(root)
    cleanups.push(() => app.unmount())
    return { app, root, router }
  }

  function stubAuthAndShellApis(sessionReply: () => Response | Promise<Response>) {
    stub((call) => {
      if (call.url.endsWith('/api/auth/session')) return sessionReply()
      if (call.url.endsWith('/api/auth/login')) return json(signedIn())
      if (call.url.endsWith('/api/auth/logout')) return json({ ok: true })
      if (call.url.includes('/api/operations/options')) return json({ projects: [] })
      if (call.url.includes('/api/collection/status')) return json({ completeness: 'unavailable', item: null })
      return json({ ok: true })
    })
  }

  it('guest, cold deep link, first login, logout and re-login on one Vue app without leaking workbench/page fetches or old business views', async () => {
    let bootLoads = 0
    const loadedRoutes: string[] = []
    setWorkbenchBootLoaderForTests(() => { bootLoads += 1; return Promise.resolve(realWorkbenchCore) })
    let authed = false
    stubAuthAndShellApis(() => json(authed ? signedIn() : signedOut))
    const { app, root, router } = createFullTestApp((name) => loadedRoutes.push(name))

    // 1) Cold guest deep link (/sales?tab=ledger) -> redirected to /login?redirect=... with ZERO workbench or protected route loads.
    await router.push('/sales?tab=ledger')
    await flush()
    assert.equal(router.currentRoute.value.name, 'login')
    assert.equal(router.currentRoute.value.query.redirect, '/sales?tab=ledger')
    assert.equal(bootLoads, 0, 'guest must never download Element Plus / AppShell')
    assert.deepEqual(loadedRoutes, [], 'guest deep link must never download protected route chunks')
    assert.ok(byAuth(root, 'login-page'))
    assert.equal(hasShell(root), false)
    assert.equal(app.component('ElButton'), undefined, 'Element Plus plugins not installed for guests')

    // 2) First login -> honours deep link /sales?tab=ledger, boots workbench once before commit, renders inside AppShell immediately.
    authed = true
    fill(root, 'syn-admin', SYN_PASSWORD)
    submitForm(root)
    await flush()
    assert.equal(router.currentRoute.value.fullPath, '/sales?tab=ledger')
    assert.equal(bootLoads, 1, 'workbench loaded once on first protected ERP route')
    assert.ok(app.component('ElButton') !== undefined, 'Element Plus installed on the single Vue app')
    assert.equal(hasShell(root), true, 'AppShell wraps the first protected render')
    assert.equal(activeScreen(root), 'sales')

    // 3) Logout from AppShell -> immediately unmounts shell and business view (no stale business view kept), routes to /login.
    authed = false
    ;(byAuth(root, 'logout')!.props.onClick as () => void)()
    await flush()
    assert.equal(router.currentRoute.value.name, 'login')
    assert.equal(hasShell(root), false, 'AppShell unmounted on logout')
    assert.equal(activeScreen(root), null, 'active business screen unmounted on logout')
    assert.ok(byAuth(root, 'login-page'))

    // 4) Re-login via LoginView, then open default landing -> reuses the single app and loaded workbench without re-importing.
    authed = true
    fill(root, 'syn-admin', SYN_PASSWORD)
    submitForm(root)
    await flush()
    await router.push('/')
    await flush()
    assert.equal(router.currentRoute.value.name, 'adv-campaigns')
    assert.equal(bootLoads, 1, 'workbench boot reused across sessions on the single Vue app')
    assert.equal(hasShell(root), true)
    assert.equal(activeScreen(root), 'adv-campaigns')
  })

  it('signed-in default, direct standalone Agent, return from Agent to ERP and back keep Agent free of workbench boot until ERP entry', async () => {
    let bootLoads = 0
    setWorkbenchBootLoaderForTests(() => { bootLoads += 1; return Promise.resolve(realWorkbenchCore) })
    stubAuthAndShellApis(() => json(signedIn()))
    const { root, router } = createFullTestApp()

    // Direct entry to standalone /agent/business: authenticated, renders Agent screen, ZERO workbench/Element Plus loads!
    await router.push('/agent/business')
    await flush()
    assert.equal(router.currentRoute.value.name, 'business-agent')
    assert.equal(bootLoads, 0, 'direct standalone Agent visit does not load Element Plus or AppShell')
    assert.equal(hasShell(root), false)
    assert.equal(activeScreen(root), 'business-agent')

    // Return from Agent to default ERP landing (/ -> /advertising/campaigns): loads workbench once and mounts AppShell.
    await router.push('/')
    await flush()
    assert.equal(router.currentRoute.value.name, 'adv-campaigns')
    assert.equal(bootLoads, 1)
    assert.equal(hasShell(root), true)
    assert.equal(activeScreen(root), 'adv-campaigns')

    // Switch back to standalone /agent/business and return to /overview: unmounts/remounts shell cleanly with 0 extra boot loads.
    await router.push('/agent/business')
    await flush()
    assert.equal(hasShell(root), false)
    assert.equal(activeScreen(root), 'business-agent')
    await router.push('/overview')
    await flush()
    assert.equal(bootLoads, 1)
    assert.equal(hasShell(root), true)
    assert.equal(activeScreen(root), 'overview')
  })

  it('retries cleanly after a failed lazy workbench import without ever painting an unstyled/shell-less business screen', async () => {
    let attempts = 0
    setWorkbenchBootLoaderForTests(() => {
      attempts += 1
      return attempts === 1 ? Promise.reject(new Error('synthetic workbench chunk failure')) : Promise.resolve(realWorkbenchCore)
    })
    stubAuthAndShellApis(() => json(signedIn()))
    const { root, router } = createFullTestApp()

    await router.push('/agent/business')
    await flush()
    assert.equal(activeScreen(root), 'business-agent')

    await assert.rejects(router.push('/sales'), /synthetic workbench chunk failure/)
    await flush()
    assert.equal(attempts, 1)
    assert.equal(router.currentRoute.value.name, 'business-agent', 'aborted navigation stays on previous safe route')
    assert.equal(hasShell(root), false)
    assert.notEqual(activeScreen(root), 'sales', 'protected ERP view never mounts without workbench styles/shell')

    await router.push('/sales')
    await flush()
    assert.equal(attempts, 2, 'cleared failed promise and retried on next navigation')
    assert.equal(router.currentRoute.value.name, 'sales')
    assert.equal(hasShell(root), true)
    assert.equal(activeScreen(root), 'sales')
  })
})
