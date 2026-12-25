import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  buildHistoryGroups,
  classifyHistoryGroup,
  filterHistoryByTitle,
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
})
