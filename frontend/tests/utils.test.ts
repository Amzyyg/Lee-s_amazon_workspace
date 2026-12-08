import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { buildSelectionText, buildSelectionTsv, buildTsv } from '../src/utils/copyFormats'
import { addDays, isIsoDate, resolvePreset, validateDateRange } from '../src/utils/dates'
import { formatDecimal, formatRelative, formatSigned, shortenMiddle } from '../src/utils/format'
import { canonical, isResultStale, sameQuery } from '../src/utils/stale'
import { campaignOptionId, buildGroupKey, buildSearchTermKey, parseCampaignOptionId } from '../src/utils/termKeys'
import { buildAxis, daysBetween, previousOffsetDays, previousOnAxis, valuesOnAxis } from '../src/utils/trend'
import type { SelectionItem } from '../src/types/advertising'

// Fixed clock for date tests: 2026-03-15 (local time).
const NOW = new Date(2026, 2, 15, 12, 0, 0)

describe('dates', () => {
  it('validates ISO calendar dates', () => {
    assert.equal(isIsoDate('2026-02-28'), true)
    assert.equal(isIsoDate('2026-02-30'), false)
    assert.equal(isIsoDate('2026-2-3'), false)
  })
  it('adds days across month boundaries', () => {
    assert.equal(addDays('2026-02-28', 1), '2026-03-01')
    assert.equal(addDays('2026-03-01', -1), '2026-02-28')
  })
  it('resolves presets and honors include-today (AC-ADV-03, AC-SAL-02)', () => {
    assert.deepEqual(resolvePreset('last7', false, NOW), { start: '2026-03-08', end: '2026-03-14' })
    assert.deepEqual(resolvePreset('last7', true, NOW), { start: '2026-03-09', end: '2026-03-15' })
    assert.deepEqual(resolvePreset('last30', false, NOW), { start: '2026-02-13', end: '2026-03-14' })
    assert.deepEqual(resolvePreset('monthToDate', true, NOW), { start: '2026-03-01', end: '2026-03-15' })
    assert.deepEqual(resolvePreset('lastMonth', false, NOW), { start: '2026-02-01', end: '2026-02-28' })
    assert.equal(resolvePreset('custom', false, NOW), null)
  })
  it('validates ranges: required, calendar, order, future', () => {
    assert.deepEqual(validateDateRange('', '2026-03-01', NOW), ['validation.dateRequired'])
    assert.deepEqual(validateDateRange('2026-13-01', '2026-03-01', NOW), ['validation.dateInvalid'])
    assert.deepEqual(validateDateRange('2026-03-10', '2026-03-01', NOW), ['validation.dateOrder'])
    assert.deepEqual(validateDateRange('2026-03-01', '2026-03-16', NOW), ['validation.dateFuture'])
    assert.deepEqual(validateDateRange('2026-03-01', '2026-03-15', NOW), [])
  })
})

describe('display formatting never alters copied values (AC-DAT-11, AC-XC-07)', () => {
  it('formats decimals for display only', () => {
    assert.equal(formatDecimal('1234.5', 'currency'), '1,234.50')
    assert.equal(formatDecimal('0.1234', 'percent'), '12.34%')
    assert.equal(formatDecimal('0', 'integer'), '0')
  })
  it('formats signed changes and relative changes', () => {
    assert.equal(formatSigned('2', 'integer'), '+2')
    assert.equal(formatSigned('-2.5', 'currency'), '-2.50')
    assert.equal(formatSigned('0', 'integer'), '0')
    assert.equal(formatRelative('0.2'), '+20.00%')
    assert.equal(formatRelative('-0.05'), '-5.00%')
  })
  it('shortens in the middle without touching the source string', () => {
    const original = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
    const shortened = shortenMiddle(original, 12)
    assert.ok(shortened.length < original.length)
    assert.ok(shortened.includes('...'))
    assert.equal(original, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789')
    assert.equal(shortenMiddle('short', 12), 'short')
  })
})

describe('copy formats (AC-ADV-39, AC-ADV-40)', () => {
  const items: SelectionItem[] = [
    {
      itemKey: 'k1',
      kind: 'targets',
      text: 'syn term',
      targetId: 'SYN-T1',
      campaignId: 'SYN-C1',
      adGroupId: 'SYN-G1',
      groupKey: 'SYN-C1:SYN-G1',
      sourceFamily: 'keyword',
      origin: 'manual',
    },
    {
      itemKey: 'k2',
      kind: 'targets',
      text: 'tab\there "quoted"',
      targetId: null,
      campaignId: 'SYN-C1',
      adGroupId: null,
      groupKey: 'SYN-C1:-',
      sourceFamily: 'productTarget',
      origin: 'automatic',
    },
  ]
  it('copies the real text and identities with the approved header', () => {
    const lines = buildSelectionTsv(items).split('\n')
    assert.equal(lines[0], 'text\titemKey\ttargetId\tcampaignId\tadGroupId\tsourceFamily\torigin')
    assert.equal(lines[1], 'syn term\tk1\tSYN-T1\tSYN-C1\tSYN-G1\tkeyword\tmanual')
  })
  it('keeps items without a target ID copyable (empty targetId cell) and escapes tabs and quotes', () => {
    const row = buildSelectionTsv(items).split('\n').slice(2).join('\n')
    assert.equal(row, '"tab\there ""quoted"""\tk2\t\tSYN-C1\t\tproductTarget\tautomatic')
  })
  it('copies one text per line', () => {
    assert.equal(buildSelectionText(items), 'syn term\ntab\there "quoted"')
  })
  it('builds a generic TSV', () => {
    assert.equal(buildTsv(['a', 'b'], [['1', null]]), 'a\tb\n1\t')
  })
})

describe('stale result detection (AC-SAL-05)', () => {
  it('canonical ignores key order', () => {
    assert.equal(canonical({ a: 1, b: [1, 2] }), canonical({ b: [1, 2], a: 1 }))
    assert.notEqual(canonical({ a: [1, 2] }), canonical({ a: [2, 1] }))
  })
  it('sameQuery requires both sides', () => {
    assert.equal(sameQuery({ a: 1 }, { a: 1 }), true)
    assert.equal(sameQuery(null, { a: 1 }), false)
  })
  it('is stale only when settled data belongs to another query', () => {
    assert.equal(isResultStale('success', { p: 1 }, { p: 2 }), true)
    assert.equal(isResultStale('error', { p: 1 }, { p: 2 }), true)
    assert.equal(isResultStale('success', { p: 1 }, { p: 1 }), false)
    // While a request is in flight the loading overlay already signals replacement.
    assert.equal(isResultStale('loading', { p: 1 }, { p: 2 }), false)
    // Nothing held, or no valid current query: not "stale".
    assert.equal(isResultStale('idle', null, { p: 2 }), false)
    assert.equal(isResultStale('success', { p: 1 }, null), false)
  })
})

describe('trend binding (AC-ADV-18/19)', () => {
  it('daysBetween counts calendar days', () => {
    assert.equal(daysBetween('2026-03-01', '2026-03-08'), 7)
    assert.equal(daysBetween('2026-03-08', '2026-03-01'), -7)
  })
  it('expands the axis over the expected range so missing days are gaps', () => {
    const axis = buildAxis(['2026-03-01', '2026-03-03'], { start: '2026-03-01', end: '2026-03-04' })
    assert.deepEqual(axis, ['2026-03-01', '2026-03-02', '2026-03-03', '2026-03-04'])
    const values = valuesOnAxis(axis, [{ date: '2026-03-01', v: '1' }, { date: '2026-03-03', v: '3' }], (p) => p.v)
    assert.deepEqual(values, ['1', null, '3', null])
  })
  it('does not turn a missing value into zero', () => {
    const values = valuesOnAxis(['2026-03-01'], [{ date: '2026-03-01', v: null as string | null }], (p) => p.v)
    assert.deepEqual(values, [null])
  })
  it('falls back to point dates when the expected range is unknown or too long', () => {
    assert.deepEqual(buildAxis(['2026-03-02', '2026-03-01'], null), ['2026-03-01', '2026-03-02'])
    assert.deepEqual(buildAxis(['2026-03-01'], { start: '2020-01-01', end: '2026-03-01' }, 100), ['2026-03-01'])
  })
  it('aligns the previous period by calendar offset', () => {
    const current = { start: '2026-03-08', end: '2026-03-10' }
    const previous = { start: '2026-03-01', end: '2026-03-03' }
    assert.equal(previousOffsetDays(current, previous), 7)
    const axis = ['2026-03-08', '2026-03-09', '2026-03-10']
    const prevPoints = [
      { date: '2026-03-01', v: 'a' },
      { date: '2026-03-03', v: 'c' },
    ]
    assert.deepEqual(previousOnAxis(axis, prevPoints, 7, (p) => p.v), ['a', null, 'c'])
  })
  it('aligns by position only when counts are equal; otherwise the previous line is not drawn', () => {
    const axis = ['2026-03-08', '2026-03-09']
    assert.deepEqual(previousOnAxis(axis, [{ date: 'x', v: '1' }, { date: 'y', v: '2' }], null, (p) => p.v), ['1', '2'])
    assert.equal(previousOnAxis(axis, [{ date: 'x', v: '1' }], null, (p) => p.v), null)
    assert.equal(previousOffsetDays(null, { start: '2026-03-01', end: '2026-03-02' }), null)
  })
})

describe('term keys (AC-ADV-37/40)', () => {
  it('builds group keys as campaignId:adGroupId or "-"', () => {
    assert.equal(buildGroupKey('C1', 'G1'), 'C1:G1')
    assert.equal(buildGroupKey('C1', null), 'C1:-')
  })
  it('search-term keys differ by family, target and group, and survive separators in the text', () => {
    const base = { campaignId: 'C1', adGroupId: 'G1', targetId: 'T1', sourceFamily: 'keyword' as const, searchTerm: 'a|b:c' }
    const key = buildSearchTermKey(base)
    assert.notEqual(key, buildSearchTermKey({ ...base, sourceFamily: 'productTarget' }))
    assert.notEqual(key, buildSearchTermKey({ ...base, targetId: 'T2' }))
    assert.notEqual(key, buildSearchTermKey({ ...base, adGroupId: null }))
    assert.notEqual(buildSearchTermKey({ ...base, searchTerm: 'a' , adGroupId: 'G1|x' }), buildSearchTermKey({ ...base, searchTerm: 'x|a', adGroupId: 'G1' }))
    assert.equal(key, buildSearchTermKey({ ...base }))
  })
  it('composite campaign option ids split at the first colon', () => {
    assert.equal(campaignOptionId('M1', 'C1'), 'M1:C1')
    assert.equal(campaignOptionId(null, 'C1'), null)
    assert.deepEqual(parseCampaignOptionId('M1:C:1'), { marketId: 'M1', campaignId: 'C:1' })
    assert.equal(parseCampaignOptionId('nocolon'), null)
    assert.equal(parseCampaignOptionId(':C1'), null)
    assert.equal(parseCampaignOptionId('M1:'), null)
  })
})
