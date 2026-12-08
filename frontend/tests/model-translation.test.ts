import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { afterEach, describe, it } from 'node:test'
import { createSSRApp, effectScope, nextTick, ref } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { parseModelSettings, saveModelCredential, reorderModelCredentials, type ModelCredential } from '../src/api/modelSettings'
import { lookupTranslations, parseTranslations, translationBatches, translationTexts } from '../src/api/translations'
import { useTermTranslations } from '../src/composables/useTermTranslations'
import { jsonResponse, stubFetch } from './helpers'
import CompetitorDayComparison from '../src/views/operations/competitorMonitoring/CompetitorDayComparison.vue'
import { parseProduct } from '../src/api/competitorMonitoring'
import { enModels } from '../src/i18n/en.models'
import { zhCNModels } from '../src/i18n/zh-CN.models'
import { beginCredentialEdit, JEV_OFFICIAL_PRESET, JEV_RELAY_PRESET } from '../src/views/modelSettings/credentialForm'
import ModelSettingsView from '../src/views/modelSettings/ModelSettingsView.vue'

let cleanup: (() => void) | null = null
const scopes: ReturnType<typeof effectScope>[] = []
afterEach(() => { for (const scope of scopes.splice(0)) scope.stop(); cleanup?.(); cleanup = null })
const signal = () => new AbortController().signal
const credential = (id: string, priority = 0) => ({ id, priority, purpose: 'translation', channel: 'Synthetic', baseUrl: 'https://api.example.test/v1', model: 'synthetic-model', secretHint: '…mask', enabled: true })
const response = (texts: string[], status = 'missing') => ({ targetLanguage: 'zh-CN', items: texts.map(text => ({ text, translation: status === 'missing' ? null : `译文:${text}`, status, errorCode: null })) })
const flush = async () => { for (let i = 0; i < 12; i++) { await Promise.resolve(); await nextTick() } }

describe('model settings and translation contracts', () => {
  it('separates purposes, orders candidates and never retains a raw secret from a response', () => {
    const value = parseModelSettings({ translation: [{ ...credential('b', 2), secret: 'SYN-DO-NOT-RETAIN' }, credential('a', 1)], jev: [], jevStatus: 'pending' })
    assert.deepEqual(value.translation.map(item => item.id), ['a', 'b'])
    assert.equal(JSON.stringify(value).includes('SYN-DO-NOT-RETAIN'), false)
    assert.throws(() => parseModelSettings({ translation: [{ ...credential('a'), purpose: 'jev' }], jev: [], jevStatus: 'pending' }))
  })
  it('uses write-only key bodies and sends ordering without keys', async () => {
    const stub = stubFetch(call => call.url.endsWith('/order') ? jsonResponse({ translation: [credential('a')], jev: [], jevStatus: 'pending' }) : jsonResponse({ credential: credential('a') }))
    cleanup = stub.restore
    await saveModelCredential(null, { purpose: 'translation', channel: 'Synthetic', baseUrl: 'https://example.test/v1', model: 'm', secret: 'SYN-KEY', enabled: true }, signal())
    await reorderModelCredentials('translation', ['a'], signal())
    assert.equal(stub.calls[0].url.includes('SYN-KEY'), false)
    assert.deepEqual(stub.calls[1].body, { purpose: 'translation', ids: ['a'] })
  })
  it('keeps exact case and word order, trims only and batches within API limits', () => {
    assert.deepEqual(translationTexts([' Red ring ', 'Red ring', 'red ring', 'ring red', null, '']), ['Red ring', 'red ring', 'ring red'])
    const batches = translationBatches(Array.from({ length: 110 }, (_, i) => `${i}${'x'.repeat(490)}`))
    assert.equal(batches.flat().length, 110)
    assert.ok(batches.every(batch => batch.length <= 50 && batch.reduce((sum, text) => sum + text.length, 0) <= 10000))
  })
  it('requires one matching result per text and valid successful translations', () => {
    assert.throws(() => parseTranslations(response(['other']), ['wanted']))
    assert.throws(() => parseTranslations({ targetLanguage: 'zh-CN', items: [{ text: 'x', translation: '', status: 'translated', errorCode: null }] }, ['x']))
    assert.equal(parseTranslations(response(['a'], 'cached'), ['a'])[0].translation, '译文:a')
  })
  it('lookup is cache-only and uses the dedicated local endpoint', async () => {
    const stub = stubFetch(() => jsonResponse(response(['a'])))
    cleanup = stub.restore
    await lookupTranslations(['a'], signal())
    assert.equal(stub.calls[0].url, '/api/translations/lookup')
  })
  it('opening only looks up, translates only misses, and does not repeat cached terms', async () => {
    const stub = stubFetch(call => {
      const texts = (call.body as { texts: string[] }).texts
      if (call.url.endsWith('/lookup')) return jsonResponse({ targetLanguage: 'zh-CN', items: texts.map(text => ({ text, translation: text === 'saved' ? '已有译文' : null, status: text === 'saved' ? 'cached' : 'missing', errorCode: null })) })
      return jsonResponse(response(texts, 'translated'))
    })
    cleanup = stub.restore
    const scope = effectScope(); scopes.push(scope)
    const view = scope.run(() => useTermTranslations(() => ['saved', 'new']))!
    await flush()
    assert.ok(stub.calls.every(call => call.url.endsWith('/lookup')))
    assert.equal(view.text('saved'), '已有译文')
    await view.translate()
    assert.deepEqual(stub.calls.find(call => call.url.endsWith('/translate'))?.body, { texts: ['new'] })
    await view.translate()
    assert.equal(stub.calls.filter(call => call.url.endsWith('/translate')).length, 1)
  })
  it('ignores late cache responses after a text/page change', async () => {
    const pending: { release?: () => void } = {}
    const stub = stubFetch(call => {
      const texts = (call.body as { texts: string[] }).texts
      if (texts[0] === 'old') return new Promise<Response>(resolve => { pending.release = () => resolve(jsonResponse(response(texts, 'cached'))) })
      return jsonResponse(response(texts, 'cached'))
    })
    cleanup = stub.restore
    const source = ref(['old']), scope = effectScope(); scopes.push(scope)
    const view = scope.run(() => useTermTranslations(() => source.value))!
    await flush(); source.value = ['new']; await flush()
    assert.ok(pending.release); pending.release(); await flush()
    assert.equal(view.text('old'), null)
    assert.equal(view.text('new'), '译文:new')
  })
  it('a transport-unknown translate is not resent until a cache read', async () => {
    const stub = stubFetch(call => {
      if (call.url.endsWith('/translate')) throw new TypeError('synthetic lost response')
      return jsonResponse(response((call.body as { texts: string[] }).texts))
    })
    cleanup = stub.restore
    const scope = effectScope(); scopes.push(scope)
    const view = scope.run(() => useTermTranslations(() => ['a']))!
    await flush(); await view.translate(); await view.translate()
    assert.equal(view.uncertain.value, true)
    assert.equal(stub.calls.filter(call => call.url.endsWith('/translate')).length, 1)
    await view.lookup()
    assert.equal(view.uncertain.value, false)
  })
})

it('competitor comparison shows both dates, real zero and previous ranks without inventing missing values', async () => {
  const base = { asin: 'B012345678', enabled: true, status: 'available', dataDate: '2026-10-30', imageUrl: null, title: null, price: '0', priceBasis: 'listed', currency: 'EUR', coupon: null, subcategoryRanks: [{ name: 'Sub A', code: 'a', rank: 7 }], providerId: 'sellersprite', sourceUpdatedAt: null, collectedAt: null }
  const current = parseProduct(base, 'current')
  const previous = parseProduct({ ...base, dataDate: '2026-10-29', price: '12.00', subcategoryRanks: [{ name: 'Sub A', code: 'a', rank: 12 }] }, 'previous')
  const render = (prior = previous) => renderToString(createSSRApp(CompetitorDayComparison, { current, previous: prior, currentDate: '2026-10-30', previousDate: '2026-10-29', today: '2026-10-30', previousFailed: false }))
  const html = await render()
  assert.ok(html.includes('今天') && html.includes('昨天') && html.includes('€0.00') && html.includes('€12.00'))
  assert.ok(html.includes('第 7 名') && html.includes('第 12 名'))
  const missing = await renderToString(createSSRApp(CompetitorDayComparison, { current, previous: null, currentDate: '2026-10-20', previousDate: '2026-10-19', today: '2026-10-30', previousFailed: true }))
  assert.ok(missing.includes('读取失败') && !missing.includes('今天') && !missing.includes('昨天'))
})

describe('JEV official and relay configuration presets', () => {
  const stored: ModelCredential = { id: 'jev-1', priority: 0, purpose: 'jev', channel: 'Existing relay', baseUrl: 'https://relay.example.test/v1', model: 'existing/model', secretHint: '…mask', enabled: false }
  const fields = (form: ReturnType<typeof beginCredentialEdit>) => ({ purpose: form.purpose, channel: form.channel, baseUrl: form.baseUrl, model: form.model, secret: form.secret, enabled: form.enabled })
  const storedFields = { purpose: 'jev' as const, channel: 'Existing relay', baseUrl: 'https://relay.example.test/v1', model: 'existing/model', secret: '', enabled: false }
  it('prefills a new JEV form with the Emrank relay preset by default and no Key', () => {
    const form = beginCredentialEdit('jev')
    assert.equal(form.editingId, null)
    assert.deepEqual(fields(form), { purpose: 'jev', channel: 'Emrank', baseUrl: 'https://emrank.tech/v1', model: 'typesafe/jev-1.13.0[slow]', secret: '', enabled: true })
    assert.deepEqual(fields(beginCredentialEdit('jev', null, false, 'relay')), fields(form))
    assert.equal(JEV_RELAY_PRESET.baseUrl.includes('/decisions'), false)
  })
  it('prefills the TypeSafe official preset with the fixed versioned model and no Key', () => {
    const form = beginCredentialEdit('jev', null, false, 'official')
    assert.equal(form.editingId, null)
    assert.deepEqual(fields(form), { purpose: 'jev', channel: 'TypeSafe', baseUrl: 'https://api.typesafe.ai/v1', model: 'jev-1.14.0', secret: '', enabled: true })
    assert.deepEqual({ ...JEV_OFFICIAL_PRESET }, { channel: 'TypeSafe', baseUrl: 'https://api.typesafe.ai/v1', model: 'jev-1.14.0' })
    assert.equal(JEV_OFFICIAL_PRESET.model, 'jev-1.14.0')
    assert.equal(JEV_OFFICIAL_PRESET.model.startsWith('typesafe/'), false)
    assert.equal(JEV_OFFICIAL_PRESET.baseUrl.includes('/systemone'), false)
    assert.notEqual(JEV_OFFICIAL_PRESET.baseUrl, JEV_RELAY_PRESET.baseUrl)
    assert.notEqual(JEV_OFFICIAL_PRESET.model, JEV_RELAY_PRESET.model)
  })
  it('keeps a new translation form blank', () => {
    const form = beginCredentialEdit('translation')
    assert.equal(form.editingId, null)
    assert.deepEqual(fields(form), { purpose: 'translation', channel: '', baseUrl: '', model: '', secret: '', enabled: true })
    assert.deepEqual(fields(beginCredentialEdit('translation', null, false, 'official')), fields(form))
  })
  it('keeps existing fields when editing or copying and never resets to a preset', () => {
    const edited = beginCredentialEdit('jev', stored)
    assert.equal(edited.editingId, 'jev-1')
    assert.deepEqual(fields(edited), storedFields)
    const copied = beginCredentialEdit('jev', stored, true)
    assert.equal(copied.editingId, null)
    assert.deepEqual(fields(copied), fields(edited))
    const editedOfficial = beginCredentialEdit('jev', stored, false, 'official')
    assert.equal(editedOfficial.editingId, 'jev-1')
    assert.deepEqual(fields(editedOfficial), storedFields)
    const copiedOfficial = beginCredentialEdit('jev', stored, true, 'official')
    assert.equal(copiedOfficial.editingId, null)
    assert.deepEqual(fields(copiedOfficial), storedFields)
  })
  it('shows JEV endpoint help for both presets without the translation chat/completions text', () => {
    const jevHelp = [enModels['models.baseHintJev'], enModels['models.jevEndpoint'], enModels['models.keyNoteJev'], zhCNModels['models.baseHintJev'], zhCNModels['models.jevEndpoint'], zhCNModels['models.keyNoteJev']].join(' ')
    assert.ok(jevHelp.includes('https://api.typesafe.ai/v1/systemone'))
    assert.ok(jevHelp.includes('https://emrank.tech/v1/decisions'))
    assert.equal(jevHelp.includes('/chat/completions'), false)
    assert.ok(enModels['models.baseHint'].includes('/chat/completions'))
    assert.ok(zhCNModels['models.baseHint'].includes('/chat/completions'))
  })
  it('describes both presets as source-implemented but unverified without a readiness claim', () => {
    assert.ok(enModels['models.jevStatus'].includes('Protocol implemented'))
    assert.ok(enModels['models.jevStatus'].includes('unverified'))
    assert.ok(zhCNModels['models.jevStatus'].includes('已实现'))
    assert.ok(zhCNModels['models.jevStatus'].includes('未验证'))
    for (const note of [enModels['models.jevNote'], zhCNModels['models.jevNote']]) {
      assert.ok(note.includes('TypeSafe') && note.includes('Emrank'))
      assert.equal(note.includes('no official provider'), false)
      assert.equal(note.includes('未配置官方供应商'), false)
      assert.equal(note.includes('verified provider'), false)
    }
    assert.ok(enModels['models.jevNote'].includes('judge this page'))
    assert.ok(zhCNModels['models.jevNote'].includes('判断本页'))
  })
  it('offers separate official and relay add actions wired in the JEV section', async () => {
    const html = await renderToString(createSSRApp(ModelSettingsView))
    assert.ok(html.includes(zhCNModels['models.addOfficial']))
    assert.ok(html.includes(zhCNModels['models.addRelay']))
    assert.ok(html.includes(zhCNModels['models.add']))
    const source = readFileSync('src/views/modelSettings/ModelSettingsView.vue', 'utf8')
    assert.ok(source.includes("@click=\"edit(purpose, undefined, false, 'official')\""))
    assert.ok(source.includes("@click=\"edit(purpose, undefined, false, 'relay')\""))
  })
})
