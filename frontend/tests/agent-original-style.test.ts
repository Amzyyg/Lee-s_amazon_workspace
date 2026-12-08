// Bounded source regression for the Agent console visual language. Offline only; no screenshot or authenticated-entry claim.
//
// Superseded authority: these checks used to compare every rule with ../讨论组/agent界面/agent-web-console.html (white/lilac
// rail, gradients). The user later chose the D:\Amazon工作台 style for the whole workbench, and task-11 rebuilt
// agentPrototype.css on the shared --yfn-* tokens (deep slate rail + precision light grid). The expected values below are
// explicit literals of that approved direction. The parser resolves the shared token declarations (styles/tokens.css :root)
// plus the `.ap` aliases; a missing token still fails. The behavioural/security contracts of the old suite are kept as they
// were: full-width chat and composer, readable report prose, the 48..170px composer bounds, native dialogs, a full-height
// edge inspector, no demo runtime or business browser storage, and the send / stop / apply handlers.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { readFileSync } from 'node:fs'
import { parse, type Node } from 'postcss'

const actual = readFileSync('src/views/agent/agentPrototype.css', 'utf8')
const tokens = readFileSync('src/styles/tokens.css', 'utf8')
const chat = readFileSync('src/views/agent/AgentChatView.vue', 'utf8')

function rulesOf(css: string): Map<string, Map<string, string>> {
  const rules = new Map<string, Map<string, string>>()
  parse(css).walkRules(rule => {
    let parent: Node['parent'] = rule.parent
    while (parent) {
      if (parent.type === 'atrule') return
      parent = parent.parent
    }
    for (const selector of rule.selector.split(',').map(value => value.trim())) {
      const declarations = rules.get(selector) ?? new Map<string, string>()
      for (const node of rule.nodes) if (node.type === 'decl') declarations.set(node.prop, node.value)
      rules.set(selector, declarations)
    }
  })
  return rules
}
const production = rulesOf(actual)
const shared = rulesOf(tokens).get(':root')
const aliases = production.get('.ap')
assert.ok(shared && aliases, 'shared :root tokens and the .ap alias block exist')
const variables = new Map([...shared, ...aliases])
function resolve(value: string): string {
  let result = value
  for (let n = 0; n < 12 && /var\(--/.test(result); n++) result = result.replace(/var\((--[\w-]+)\)/g, (_, key: string) => {
    assert.ok(variables.has(key), `missing variable ${key}`)
    return variables.get(key)!
  })
  assert.doesNotMatch(result, /var\(--/, `unresolved token in ${value}`)
  return result.replace(/\s+/g, '').replace(/#ffffff/gi, '#fff').toLowerCase()
}
/** Every listed property of `selector` resolves to the explicit approved value. */
function expect(selector: string, expected: Record<string, string>): void {
  const rule = production.get(selector)
  assert.ok(rule, `${selector}: rule exists`)
  for (const [property, value] of Object.entries(expected)) {
    const declared = rule.get(property)
    assert.ok(declared !== undefined, `${selector}: property ${property} exists`)
    assert.equal(resolve(declared), value.replace(/\s+/g, '').replace(/#ffffff/gi, '#fff').toLowerCase(), `${selector}: ${property}`)
  }
}
const LINE = '1px solid #d8dee9'
const PANEL_SHADOW = '0 1px 2px rgba(15,23,42,0.035)'
const POP_SHADOW = '0 10px 28px rgba(15,23,42,0.14),0 2px 6px rgba(15,23,42,0.06)'

describe('approved Agent console visual source: workbench --yfn-* tokens (deep slate rail + light grid)', () => {
  it('uses the workbench canvas, ink and system typography, not the old lilac HTML or gray docs palette', () => {
    expect('.ap', { background: '#f2f4f8', color: '#0f172a', 'font-family': '-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei","Helvetica Neue",Arial,sans-serif', 'font-size': '13px', 'line-height': '1.5' })
    assert.match(actual, /Visual language: the workbench --yfn-\* tokens \(frontend\/src\/styles\/tokens\.css\)/)
    assert.doesNotMatch(actual, /agent-web-console\.html|--accent:#4f5bd5|--bg:#f5f6f8/)
    const declarations = actual.replace(/\/\*[\s\S]*?\*\//g, '')
    assert.doesNotMatch(declarations, /#[0-9a-f]{3,8}\b|rgba?\(/i, 'every colour comes from a shared token')
  })
  it('uses the deep slate rail, indigo brand mark, quiet rail action and indigo active navigation', () => {
    expect('.nav', { background: '#141b2d', 'border-right': '1px solid #0f1523', color: '#cbd5e1' })
    expect('.nav-head', { padding: '0 10px 0 12px', gap: '9px', height: '46px' })
    expect('.brand-mark', { width: '26px', height: '26px', 'border-radius': '5px', background: 'linear-gradient(135deg,#4f46e5 0%,#6366f1 100%)', 'box-shadow': 'inset 0 1px 0 rgba(255,255,255,0.22)' })
    expect('.new-conv', { margin: '10px 8px 4px', padding: '0 10px', 'border-radius': '5px', background: 'rgba(255,255,255,0.03)', color: '#f8fafc', 'font-size': '12.5px' })
    expect('.nav-item', { color: '#cbd5e1', background: 'transparent' })
    expect('.nav-item.active', { background: '#4f46e5', color: '#fff', 'font-weight': '600', 'box-shadow': 'inset 0 1px 0 rgba(255,255,255,0.18),0 1px 3px rgba(0,0,0,0.26)' })
  })
  it('keeps readable full-width chat on white panels over the light canvas', () => {
    expect('.topbar', { height: '46px', padding: '0 12px 0 14px', background: '#fff', 'border-bottom': LINE })
    expect('.thread', { padding: '16px 18px 12px', gap: '14px', 'max-width': 'none' })
    expect('.bubble', { background: '#eef2ff', color: '#0f172a', padding: '8px 12px', 'border-radius': '6px', 'font-size': '14px', 'line-height': '1.65', 'box-shadow': 'none' })
    expect('.answer', { 'font-size': '14px', 'line-height': '1.75', color: '#1e293b' })
    expect('.answer p', { margin: '0 0 10px' })
    assert.doesNotMatch(actual, /820px/, 'no fixed center column cap')
  })
  it('keeps the composer full width with its indigo send control and the 48..170px input bounds', () => {
    expect('.composer-wrap', { padding: '8px 18px 10px', background: '#f2f4f8' })
    expect('.composer-in', { margin: '0 auto', 'max-width': 'none' })
    for (const selector of ['.composer-notice', '.composer-secondary']) expect(selector, { 'max-width': 'none' })
    expect('.composer', { background: '#fff', border: LINE, 'border-radius': '6px', 'box-shadow': PANEL_SHADOW })
    expect('.send', { width: '28px', height: '28px', 'border-radius': '5px', background: '#4f46e5', color: '#fff', 'box-shadow': 'none' })
    assert.match(chat, /<div class="body">/)
    assert.match(chat, /<div class="composer-in">/)
    assert.match(chat, /Math\.min\(170, Math\.max\(48, area\.scrollHeight\)\)/)
  })
  it('shares the compact card, small control, tag and native dialog geometry across management pages', () => {
    expect('.card', { background: '#fff', border: LINE, 'border-radius': '6px', padding: '10px 12px', 'box-shadow': PANEL_SHADOW })
    expect('.btn', { padding: '0 10px', 'border-radius': '5px', 'font-size': '12px', 'font-weight': '600', color: '#334155', border: LINE, background: '#fff', 'box-shadow': 'none' })
    expect('.btn.primary', { background: '#4f46e5', color: '#fff', 'border-color': '#4f46e5', 'box-shadow': 'none' })
    expect('.btn.sm', { padding: '0 9px', 'font-size': '11.5px', 'border-radius': '5px' })
    expect('.tag', { gap: '4px', 'font-size': '11px', 'font-weight': '600', padding: '0 6px', 'border-radius': '4px', 'letter-spacing': '0' })
    expect('.dlg', { background: '#fff', border: LINE, 'border-radius': '6px', 'box-shadow': POP_SHADOW })
    assert.match(readFileSync('src/views/agent/AgentAssetDialog.vue', 'utf8'), /<dialog ref="element" class="dlg"[^>]*@cancel\.prevent="close">/, 'management dialogs stay native <dialog> elements')
  })
  it('keeps the side panel on the subtle light grid with white head strips', () => {
    expect('.side', { background: '#f8fafc', 'border-left': LINE })
    expect('.side-head', { height: '46px', padding: '0 8px 0 10px', gap: '8px', 'border-bottom': LINE, background: '#fff' })
    expect('.side-body', { padding: '10px', gap: '10px' })
    expect('.card-h', { gap: '7px', 'margin-bottom': '10px' })
  })
  it('does not import the original demo runtime or store business state in browser storage', () => {
    assert.doesNotMatch(chat, /agent-web-console\.html|prototype-data|visual-fixtures|localStorage\.setItem|sessionStorage\.setItem|<iframe/)
    assert.match(chat, /@submit\.prevent="send"/)
    assert.match(chat, /@click="stop"/)
    assert.match(chat, /@click="applySelection"/)
  })
  it('uses a full-height edge inspector instead of a floating docs card', () => {
    expect('.inspector', { position: 'fixed', top: '0', right: '0', bottom: '0', background: '#fff', 'border-left': LINE, 'box-shadow': POP_SHADOW })
    expect('.insp-h', { padding: '0 10px 0 14px', gap: '8px', 'border-bottom': LINE })
    expect('.insp-b', { padding: '14px' })
    expect('.insp-f', { padding: '8px 14px', gap: '8px', 'border-top': LINE })
  })
})
