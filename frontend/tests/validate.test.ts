import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  ValidationError,
  decOrNull,
  echoMatching,
  echoNone,
  parseComparisonValue,
  parseListEnvelope,
  parseMetricValue,
  rec,
} from '../src/api/validate'
import { listBody } from './helpers'

const asValidation = (error: unknown): boolean => error instanceof ValidationError

describe('decimal strings (AC-XC-07)', () => {
  it('accepts signed decimal strings and null', () => {
    assert.equal(decOrNull('12.50', '$'), '12.50')
    assert.equal(decOrNull('-3', '$'), '-3')
    assert.equal(decOrNull(null, '$'), null)
  })
  it('rejects JS numbers and exponent forms', () => {
    assert.throws(() => decOrNull(12.5, '$'), asValidation)
    assert.throws(() => decOrNull('1e3', '$'), asValidation)
    assert.throws(() => decOrNull('', '$'), asValidation)
  })
})

describe('metric value consistency: missing never becomes zero (AC-XC-03)', () => {
  it('keeps present, zero, missing and unknown distinct', () => {
    assert.deepEqual(parseMetricValue({ value: '5.00', state: 'present' }, '$'), { value: '5.00', state: 'present' })
    assert.deepEqual(parseMetricValue({ value: '0.00', state: 'zero' }, '$'), { value: '0.00', state: 'zero' })
    assert.deepEqual(parseMetricValue({ value: null, state: 'missing' }, '$'), { value: null, state: 'missing' })
    assert.deepEqual(parseMetricValue({ value: null, state: 'unknown' }, '$'), { value: null, state: 'unknown' })
  })
  it('rejects a present or zero state without a value', () => {
    assert.throws(() => parseMetricValue({ value: null, state: 'present' }, '$'), asValidation)
    assert.throws(() => parseMetricValue({ value: null, state: 'zero' }, '$'), asValidation)
  })
  it('rejects a zero state that carries a non-zero value', () => {
    assert.throws(() => parseMetricValue({ value: '1.00', state: 'zero' }, '$'), asValidation)
  })
  it('rejects a missing or unknown state that carries a value', () => {
    assert.throws(() => parseMetricValue({ value: '0.00', state: 'missing' }, '$'), asValidation)
    assert.throws(() => parseMetricValue({ value: '0', state: 'unknown' }, '$'), asValidation)
  })
  it('allows negative values (organic orders may be negative)', () => {
    assert.deepEqual(parseMetricValue({ value: '-4', state: 'present' }, '$'), { value: '-4', state: 'present' })
  })
})

describe('comparison baseline rules (AC-ADV-17)', () => {
  it('accepts a present baseline', () => {
    const value = parseComparisonValue(
      { current: '12.00', previous: '10.00', baselineState: 'present', absoluteChange: '2.00', relativeChange: '0.2' },
      '$',
    )
    assert.equal(value.relativeChange, '0.2')
  })
  it('accepts a zero baseline only with a zero previous value and no relative change', () => {
    const ok = parseComparisonValue(
      { current: '3', previous: '0', baselineState: 'zero', absoluteChange: '3', relativeChange: null },
      '$',
    )
    assert.equal(ok.baselineState, 'zero')
    assert.throws(
      () => parseComparisonValue({ current: '3', previous: '2', baselineState: 'zero', absoluteChange: '1', relativeChange: null }, '$'),
      asValidation,
    )
    assert.throws(
      () => parseComparisonValue({ current: '3', previous: '0', baselineState: 'zero', absoluteChange: '3', relativeChange: '1' }, '$'),
      asValidation,
    )
  })
  it('a missing baseline carries no previous value and no change figures', () => {
    const ok = parseComparisonValue(
      { current: '3', previous: null, baselineState: 'missing', absoluteChange: null, relativeChange: null },
      '$',
    )
    assert.equal(ok.previous, null)
    // A missing baseline reported as zero change would turn "missing" into "zero".
    assert.throws(
      () => parseComparisonValue({ current: '3', previous: null, baselineState: 'missing', absoluteChange: '0', relativeChange: null }, '$'),
      asValidation,
    )
    assert.throws(
      () => parseComparisonValue({ current: '3', previous: '0', baselineState: 'missing', absoluteChange: null, relativeChange: null }, '$'),
      asValidation,
    )
  })
  it('a present baseline needs a previous value', () => {
    assert.throws(
      () => parseComparisonValue({ current: '3', previous: null, baselineState: 'present', absoluteChange: null, relativeChange: null }, '$'),
      asValidation,
    )
  })
})

describe('strict queryEcho (AC-XC-09): no silent fallback to the client request', () => {
  const request = { text: 'abc', page: 2, shopIds: ['SYN-S1'], sort: null as null | { field: string }, flag: false }

  it('rejects a missing echo', () => {
    assert.throws(() => echoMatching(request)(undefined, '$.queryEcho'), asValidation)
    assert.throws(() => echoMatching(request)(null, '$.queryEcho'), asValidation)
  })
  it('rejects a missing non-empty key (the server dropped a filter)', () => {
    assert.throws(() => echoMatching(request)({ text: 'abc', shopIds: ['SYN-S1'] }, '$.queryEcho'), /page/)
    assert.throws(() => echoMatching(request)({ page: 2, shopIds: ['SYN-S1'] }, '$.queryEcho'), /text/)
  })
  it('rejects a value of the wrong kind', () => {
    assert.throws(() => echoMatching(request)({ text: 'abc', page: '2', shopIds: ['SYN-S1'] }, '$.queryEcho'), asValidation)
    assert.throws(() => echoMatching(request)({ text: 'abc', page: 2, shopIds: 'SYN-S1' }, '$.queryEcho'), asValidation)
  })
  it('returns the SERVER echo, not the request', () => {
    const echo = echoMatching(request)({ text: 'normalized', page: 2, shopIds: [], sort: null, flag: false }, '$.queryEcho')
    assert.equal(echo.text, 'normalized')
    assert.deepEqual(echo.shopIds, [])
  })
  it('accepts null for a key (the server did not apply it) and restores omitted empty values as empty', () => {
    const empty = { text: '', shopIds: [] as string[], sort: null, page: 1 }
    const echo = echoMatching(empty)({ page: 1 }, '$.queryEcho')
    assert.equal(echo.text, '')
    assert.deepEqual(echo.shopIds, [])
    assert.equal(echo.sort, null)
    const nulled = echoMatching(request)({ text: null, page: 2, shopIds: ['SYN-S1'], flag: false }, '$.queryEcho')
    assert.equal(nulled.text, null)
  })
  it('echoNone does not require an echo', () => {
    assert.deepEqual(echoNone()(undefined, '$'), {})
  })
})

describe('list envelope', () => {
  const parseRow = (raw: unknown, path: string): { id: string } => ({ id: String(rec(raw, path).id) })
  const parseEcho = echoMatching({ page: 1 })

  it('parses rows, count and the server echo', () => {
    const body = listBody([{ id: 'a' }], { page: 1 }, { count: 7 })
    const parsed = parseListEnvelope(body, parseRow, parseEcho)
    assert.equal(parsed.rows.length, 1)
    assert.equal(parsed.count, 7)
    assert.equal(parsed.totals, null)
  })
  it('keeps an unknown count as null (not zero)', () => {
    const parsed = parseListEnvelope(listBody([], { page: 1 }, { count: null }), parseRow, parseEcho)
    assert.equal(parsed.count, null)
  })
  it('rejects a negative count and non-positive paging', () => {
    assert.throws(() => parseListEnvelope(listBody([], { page: 1 }, { count: -1 }), parseRow, parseEcho), asValidation)
    assert.throws(() => parseListEnvelope(listBody([], { page: 1 }, { page: 0 }), parseRow, parseEcho), asValidation)
    assert.throws(() => parseListEnvelope(listBody([], { page: 1 }, { pageSize: 0 }), parseRow, parseEcho), asValidation)
  })
  it('rejects an unknown completeness value', () => {
    assert.throws(() => parseListEnvelope(listBody([], { page: 1 }, { completeness: 'maybe' }), parseRow, parseEcho), asValidation)
  })
  it('carries partial completeness, warnings and unavailable reasons through', () => {
    const parsed = parseListEnvelope(
      listBody([], { page: 1 }, { completeness: 'partial', warnings: ['one day missing'], unavailableReason: null }),
      parseRow,
      parseEcho,
    )
    assert.equal(parsed.completeness, 'partial')
    assert.deepEqual(parsed.warnings, ['one day missing'])
  })
})
