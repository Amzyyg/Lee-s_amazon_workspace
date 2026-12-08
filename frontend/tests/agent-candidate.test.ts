// M3.1: diagnostics -> standalone Agent candidate scope. Offline pure-helper and source evidence only (no browser, no network,
// no model, no business API); it does not prove the rendered page or live backend validation.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  CANDIDATE_KEYS,
  candidateFromDiagnostics,
  candidateLocation,
  candidateQuery,
  checkCandidate,
  parseAgentCandidate,
  type AgentCandidate,
} from '../src/views/agent/agentCandidate'
import { scopesEqual } from '../src/views/agent/agentModel'
import type { BusinessOptions } from '../src/types/agent'
import type { DiagnosticsAsinQuery } from '../src/types/businessDiagnostics'

const sources = import.meta.glob(['../src/views/agent/AgentChatView.vue', '../src/views/diagnostics/BdAsinWorkspace.vue'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const chatSource = sources['../src/views/agent/AgentChatView.vue']!.replace(/\r\n/g, '\n')
const workspaceSource = sources['../src/views/diagnostics/BdAsinWorkspace.vue']!.replace(/\r\n/g, '\n')

const CANDIDATE: AgentCandidate = { sourceAccount: 'acct-a', marketId: 'US', asin: 'B012345678', endDate: '2026-11-04', displayCurrency: 'CNY' }
const REQUESTED: DiagnosticsAsinQuery = { sourceAccount: 'acct-a', marketId: 'US', endDate: null, displayCurrency: 'CNY', asin: 'B012345678' }

type Response = NonNullable<Parameters<typeof candidateFromDiagnostics>[0]>
function response(patch: { identity?: Record<string, unknown>; queryEcho?: Record<string, unknown>; endDate?: string; conversion?: unknown } = {}): Response {
  return {
    identity: { sourceAccount: 'acct-a', marketId: 'US', asin: 'B012345678', ...patch.identity },
    queryEcho: { route: 'asin', sourceAccount: 'acct-a', marketId: 'US', asin: 'B012345678', endDate: '2026-11-04', displayCurrency: 'CNY', ...patch.queryEcho },
    endDate: patch.endDate ?? '2026-11-04',
    conversion: 'conversion' in patch ? patch.conversion : { requested: 'CNY', applied: 'CNY', rateAsOf: null, rateSource: null, unavailableReason: null },
  } as unknown as Response
}

const OPTIONS: BusinessOptions = {
  available: true,
  businessDate: '2026-11-05',
  defaultEndDate: '2026-11-04',
  timeZone: 'Asia/Shanghai',
  currencies: ['CNY', 'USD'],
  shops: [
    { sourceAccount: 'acct-a', marketId: 'US', label: 'Shop A · US', siteCode: 'US' },
    { sourceAccount: 'acct-a', marketId: 'DE', label: 'Shop A · DE', siteCode: 'DE' },
    { sourceAccount: 'acct-b', marketId: 'US', label: 'Shop B · US', siteCode: 'US' },
  ],
}

function body(source: string, name: string): string {
  const start = source.indexOf(`function ${name}(`)
  assert.ok(start >= 0, name)
  return source.slice(start, source.indexOf('\n}\n', start))
}

describe('diagnostics link identity', () => {
  it('builds the exact five-field candidate from the confirmed response, with the resolved end date', () => {
    const candidate = candidateFromDiagnostics(response(), REQUESTED)
    assert.deepEqual(candidate, CANDIDATE)
    const location = candidateLocation(candidate!)
    assert.equal(location.name, 'agent-chat')
    assert.deepEqual(Object.keys(location.query).sort(), [...CANDIDATE_KEYS].sort())
    assert.deepEqual(location.query, { acct: 'acct-a', mkt: 'US', asin: 'B012345678', end: '2026-11-04', cur: 'CNY' })
    // The Agent page accepts exactly what the diagnostics page built (round trip).
    const parsed = parseAgentCandidate(location.query)
    assert.equal(parsed.status, 'ok')
    assert.ok(parsed.status === 'ok' && scopesEqual(parsed.candidate, candidate))
  })

  it('uses the response end date when the request asked for the server default, and the currency the server really applied', () => {
    const original = candidateFromDiagnostics(response({ conversion: { requested: 'CNY', applied: 'original', rateAsOf: null, rateSource: null, unavailableReason: 'x' } }), REQUESTED)
    assert.equal(original?.displayCurrency, 'original')
    assert.equal(original?.endDate, '2026-11-04')
    const explicit = candidateFromDiagnostics(response({ queryEcho: { endDate: '2026-10-20' }, endDate: '2026-10-20' }), { ...REQUESTED, endDate: '2026-10-20' })
    assert.equal(explicit?.endDate, '2026-10-20')
  })

  it('offers no link without a loaded, self-consistent response of THIS ASIN and scope', () => {
    assert.equal(candidateFromDiagnostics(null, REQUESTED), null, 'before data is loaded')
    assert.equal(candidateFromDiagnostics(undefined, REQUESTED), null)
    assert.equal(candidateFromDiagnostics(response({ queryEcho: { route: 'dashboard' } }), REQUESTED), null, 'dashboard response')
    assert.equal(candidateFromDiagnostics(response({ identity: { asin: 'B099999999' }, queryEcho: { asin: 'B099999999' } }), REQUESTED), null, 'stale response of another ASIN')
    assert.equal(candidateFromDiagnostics(response({ identity: { sourceAccount: 'acct-b' } }), REQUESTED), null, 'identity of another account')
    assert.equal(candidateFromDiagnostics(response({ queryEcho: { marketId: 'DE' } }), REQUESTED), null, 'echo of another market')
    assert.equal(candidateFromDiagnostics(response({ queryEcho: { asin: null } }), REQUESTED), null, 'echo without an ASIN')
    assert.equal(candidateFromDiagnostics(response({ queryEcho: { endDate: '2026-11-03' } }), REQUESTED), null, 'echo date differs from response date')
    assert.equal(candidateFromDiagnostics(response(), { ...REQUESTED, endDate: '2026-11-01' }), null, 'requested date differs from response date')
    assert.equal(candidateFromDiagnostics(response({ queryEcho: { displayCurrency: 'USD' } }), REQUESTED), null, 'echoed currency is not the requested one')
    assert.equal(candidateFromDiagnostics(response({ conversion: null }), REQUESTED), null, 'no conversion statement')
    assert.equal(candidateFromDiagnostics(response({ conversion: { applied: 'XYZ' } }), REQUESTED), null, 'unknown applied currency')
  })

  it('offers no link for an ASIN or date the Agent could never bind', () => {
    assert.equal(candidateFromDiagnostics(response({ identity: { asin: 'b012345678' }, queryEcho: { asin: 'b012345678' } }), { ...REQUESTED, asin: 'b012345678' }), null, 'lowercase')
    assert.equal(candidateFromDiagnostics(response({ identity: { asin: 'B01234567' }, queryEcho: { asin: 'B01234567' } }), { ...REQUESTED, asin: 'B01234567' }), null, 'too short')
    assert.equal(candidateFromDiagnostics(response({ queryEcho: { endDate: '2026-02-30' }, endDate: '2026-02-30' }), { ...REQUESTED, endDate: '2026-02-30' }), null, 'impossible date')
  })
})

describe('strict candidate parsing (the URL is untrusted)', () => {
  const full = candidateQuery(CANDIDATE) as Record<string, unknown>
  const without = (key: string): Record<string, unknown> => Object.fromEntries(Object.entries(full).filter(([name]) => name !== key))

  it('ordinary /agent visits are not proposals, whatever else the query holds', () => {
    assert.deepEqual(parseAgentCandidate({}), { status: 'none' })
    assert.deepEqual(parseAgentCandidate({ foo: '1' }), { status: 'none' })
    assert.deepEqual(parseAgentCandidate(null), { status: 'none' })
    assert.deepEqual(parseAgentCandidate(undefined), { status: 'none' })
  })

  it('accepts exactly the five single string fields', () => {
    assert.deepEqual(parseAgentCandidate(full), { status: 'ok', candidate: CANDIDATE })
    for (const currency of ['original', 'CNY', 'EUR', 'GBP', 'USD']) assert.equal(parseAgentCandidate({ ...full, cur: currency }).status, 'ok', currency)
  })

  it('rejects a partial, repeated, valueless or extended shape', () => {
    for (const key of CANDIDATE_KEYS) assert.deepEqual(parseAgentCandidate(without(key)), { status: 'invalid', reason: 'shape' }, `missing ${key}`)
    assert.deepEqual(parseAgentCandidate({ ...full, asin: ['B012345678', 'B099999999'] }), { status: 'invalid', reason: 'shape' })
    assert.deepEqual(parseAgentCandidate({ ...full, end: null }), { status: 'invalid', reason: 'shape' })
    assert.deepEqual(parseAgentCandidate({ ...full, extra: 'x' }), { status: 'invalid', reason: 'shape' })
    assert.deepEqual(parseAgentCandidate({ ...without('asin'), foo: '1' }), { status: 'invalid', reason: 'shape' })
  })

  it('rejects malformed values field by field, never normalizing them', () => {
    assert.deepEqual(parseAgentCandidate({ ...full, acct: '' }), { status: 'invalid', reason: 'account' })
    assert.deepEqual(parseAgentCandidate({ ...full, acct: ' acct-a' }), { status: 'invalid', reason: 'account' })
    assert.deepEqual(parseAgentCandidate({ ...full, acct: 'a'.repeat(129) }), { status: 'invalid', reason: 'account' })
    assert.deepEqual(parseAgentCandidate({ ...full, acct: 'acct\u0000a' }), { status: 'invalid', reason: 'account' })
    assert.deepEqual(parseAgentCandidate({ ...full, mkt: '' }), { status: 'invalid', reason: 'market' })
    assert.deepEqual(parseAgentCandidate({ ...full, mkt: 'U S\n' }), { status: 'invalid', reason: 'market' })
    for (const asin of ['b012345678', 'B01234567', 'B0123456789', 'B01234567!', ' B012345678', '']) assert.deepEqual(parseAgentCandidate({ ...full, asin }), { status: 'invalid', reason: 'asin' }, asin)
    for (const end of ['2026-02-30', '2026-13-01', '2026-1-1', '20261104', '2026-11-04T00:00:00Z', '']) assert.deepEqual(parseAgentCandidate({ ...full, end }), { status: 'invalid', reason: 'date' }, end)
    for (const cur of ['cny', 'JPY', '', 'ORIGINAL']) assert.deepEqual(parseAgentCandidate({ ...full, cur }), { status: 'invalid', reason: 'currency' }, cur)
  })
})

describe('candidate acceptance against the real shop options (no fallback, no substitution)', () => {
  it('accepts only an exact account + market + date + currency match and returns the scope unchanged', () => {
    const check = checkCandidate(CANDIDATE, OPTIONS)
    assert.deepEqual(check.issues, [])
    assert.ok(check.scope !== null && scopesEqual(check.scope, CANDIDATE))
    assert.equal(check.shopLabel, 'Shop A · US')
    assert.ok(checkCandidate({ ...CANDIDATE, displayCurrency: 'original' }, OPTIONS).scope !== null, 'original is always offered')
    assert.ok(checkCandidate({ ...CANDIDATE, endDate: '2026-09-01' }, OPTIONS).scope !== null, 'an older date is a valid explicit choice')
  })

  it('rejects a cross-shop candidate instead of picking the first or a similar shop', () => {
    for (const other of [{ sourceAccount: 'acct-c' }, { marketId: 'JP' }, { sourceAccount: 'acct-b', marketId: 'DE' }, { sourceAccount: 'ACCT-A' }]) {
      const check = checkCandidate({ ...CANDIDATE, ...other }, OPTIONS)
      assert.equal(check.scope, null, JSON.stringify(other))
      assert.deepEqual(check.issues.map((issue) => issue.key), ['agent.scope.err.shop'])
    }
  })

  it('rejects a date later than the options allow, and a currency the options do not offer', () => {
    const late = checkCandidate({ ...CANDIDATE, endDate: '2026-11-05' }, OPTIONS)
    assert.equal(late.scope, null)
    assert.deepEqual(late.issues.map((issue) => issue.key), ['agent.scope.err.dateLate'])
    assert.deepEqual(late.issues[0]?.params, { date: '2026-11-04' })
    const currency = checkCandidate({ ...CANDIDATE, displayCurrency: 'EUR' }, OPTIONS)
    assert.equal(currency.scope, null)
    assert.deepEqual(currency.issues.map((issue) => issue.key), ['agent.scope.err.currency'])
  })

  it('reports every failing field together and never binds a partially matching candidate', () => {
    const check = checkCandidate({ ...CANDIDATE, sourceAccount: 'nope', endDate: '2027-01-01', displayCurrency: 'GBP' }, OPTIONS)
    assert.equal(check.scope, null)
    assert.deepEqual(check.issues.map((issue) => issue.key), ['agent.scope.err.shop', 'agent.scope.err.dateLate', 'agent.scope.err.currency'])
  })

  it('missing options (never loaded) produce an explanation, not a scope', () => {
    const check = checkCandidate(CANDIDATE, null)
    assert.equal(check.scope, null)
    assert.deepEqual(check.issues.map((issue) => issue.key), ['agent.candidate.err.noOptions'])
    assert.equal(checkCandidate(CANDIDATE, { ...OPTIONS, shops: [] }).scope, null, 'an empty shop list binds nothing')
  })
})

describe('no implicit action (source evidence)', () => {
  it('reading the URL is a pure parse: no session, options, scope, prompt or conversation change', () => {
    const apply = body(chatSource, 'applyRouteCandidate')
    assert.match(apply, /parseAgentCandidate\(route\.query\)/)
    assert.doesNotMatch(apply, /loadScopeOptions|fetchBusinessOptions|createAgentSession|streamAgentMessage|send\(|writeScope|draftScope|newConversation|openSession|updateAgentSession|checkProposal|acceptProposal/)
    const watcher = chatSource.slice(chatSource.indexOf('watch(\n  () => (route.name'), chatSource.indexOf('/** Explicit click: loads the REAL shop options'))
    assert.match(watcher, /immediate: true/)
    assert.doesNotMatch(watcher, /loadScopeOptions|checkProposal|acceptProposal|newConversation|draftScope|send\(/)
  })

  it('checking and binding run only from explicit clicks, and binding only into a fresh draft', () => {
    assert.equal((chatSource.match(/(?<!function )checkProposal\(\)/g) ?? []).length, 0, 'never called from script')
    assert.equal((chatSource.match(/(?<!function )acceptProposal\(\)/g) ?? []).length, 0, 'never called from script')
    assert.match(chatSource, /@click="checkProposal"/)
    assert.match(chatSource, /@click="acceptProposal"/)
    const accept = body(chatSource, 'acceptProposal')
    assert.match(accept, /proposalCheck\.value\?\.scope/)
    assert.match(accept, /!canBindProposal\.value/)
    assert.match(accept, /newConversation\(\)/)
    assert.match(accept, /draftScope\.value = scope/)
    assert.doesNotMatch(accept, /writeScope|updateAgentSessionBusinessScope|openSession|send\(|streamAgentMessage|createAgentSession/)
    assert.match(chatSource, /const canBindProposal = computed\(\(\) => canBindProposalScope\.value && !proposalBusy\.value\)/)
    assert.match(chatSource, /const proposalBusy = computed\(\(\) => busy\.value \|\| sessionLoading\.value\)/)
  })

  it('ignores stale async answers and unmount, and an ordinary /agent visit shows no proposal', () => {
    assert.match(body(chatSource, 'checkProposal'), /token !== proposalToken/)
    assert.match(body(chatSource, 'resetProposal'), /proposalToken \+= 1/)
    assert.match(body(chatSource, 'applyRouteCandidate'), /proposalToken \+= 1/)
    const unmount = chatSource.slice(chatSource.indexOf('onBeforeUnmount(() =>'))
    assert.match(unmount.slice(0, unmount.indexOf('\n})\n')), /proposalToken \+= 1/)
    assert.match(chatSource, /v-if="proposal\.status\s*!==\s*'none'"/)
    assert.match(body(chatSource, 'dismissProposal'), /router\.replace\(\{ name: 'agent-chat' \}\)/)
  })

  it('the diagnostics workspace offers one clearly named link only from the loaded response', () => {
    assert.equal((workspaceSource.match(/data-agent="investigate"/g) ?? []).length, 1)
    assert.match(workspaceSource, /<router-link v-if="agentLink"[^>]*:to="agentLink"/)
    assert.match(workspaceSource, /candidateFromDiagnostics\(data\.value, props\.scope\)/)
    assert.match(workspaceSource, /agent\.link\.investigate'\)/)
    assert.doesNotMatch(workspaceSource, /fetchAgent|createAgentSession|streamAgentMessage|fetchBusinessOptions/, 'the link navigates only')
  })
})
