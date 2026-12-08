// Shared currency-conversion guards (offline, synthetic values only).
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { capabilityOf, conversionOf, enforceConversion } from '../src/api/conversion'
import { echoMatching } from '../src/api/validate'

const conversion = { requested: 'CNY', applied: 'CNY', rateAsOf: '2026-09', rateSource: 'SYN', unavailableReason: null }

describe('conversion integrity (all money pages)', () => {
  it('accepts a claimed conversion only when every line carries the applied currency', () => {
    enforceConversion(conversion, 'CNY', [{ path: '$.rows[0].currency', currency: 'CNY' }])
    assert.throws(() => enforceConversion(conversion, 'CNY', [{ path: '$.rows[0].currency', currency: 'USD' }]), /rows\[0\]/)
    assert.throws(() => enforceConversion(conversion, 'EUR', []), /expected EUR/)
  })

  it('claims nothing when the server applied original or sent no statement', () => {
    enforceConversion(null, 'CNY', [{ path: '$.rows[0].currency', currency: 'USD' }])
    enforceConversion({ ...conversion, applied: 'original' }, 'CNY', [{ path: '$.rows[0].currency', currency: 'USD' }])
  })

  it('reads a missing capability as unavailable and a missing statement as null', () => {
    assert.equal(capabilityOf({}).state, 'unavailable')
    assert.equal(conversionOf({}), null)
    assert.equal(capabilityOf({ conversion: { state: 'available', currencies: ['CNY'], rateAsOf: '2026-09', unavailableReason: null } }).state, 'available')
  })

  it('lets queryEcho omit displayCurrency but never contradict it', () => {
    const parse = echoMatching({ displayCurrency: 'CNY', page: 1 })
    assert.doesNotThrow(() => parse({ page: 1 }, '$.queryEcho'))
    assert.doesNotThrow(() => parse({ page: 1, displayCurrency: 'CNY' }, '$.queryEcho'))
    assert.throws(() => parse({ page: 1, displayCurrency: 'USD' }, '$.queryEcho'), /displayCurrency/)
  })
})
