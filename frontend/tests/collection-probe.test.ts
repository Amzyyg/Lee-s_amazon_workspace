import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { readFileSync } from 'node:fs'
import { parseCollectionHealth } from '../src/api/collection'
import { t } from '../src/i18n'
import { JEV_RELAY_PRESET } from '../src/views/modelSettings/credentialForm'

const task = (overrides: Record<string, unknown> = {}) => ({
  taskId: '121', name: 'Keyword task', command: 'yfn_new/yfn_keyword_monitoring.py', kind: 'keywordMonitoring',
  interfaceId: 'keyword_rank_daily', interfaceIds: ['keyword_rank_daily'], module: 'keywordMonitoring', schedule: '0 9 * * *',
  scheduleKind: 'cron', disabled: false, status: 1, state: 'succeeded', dataState: 'partial', instancePhase: 'finished',
  instanceSettled: true, exitCode: 0, startedAt: '2026-11-09T09:00:00+08:00', finishedAt: '2026-11-09T09:01:00+08:00',
  reason: 'Exit 0; one scope incomplete', problem: null, ...overrides,
})
const body = (tasks: unknown[] = [task()]) => ({
  checkedAt: '2026-11-09T12:00:00+08:00', businessDate: '2026-11-09', businessTimeZone: 'Asia/Shanghai',
  summary: { taskCount: tasks.length, interfaceCount: 0, succeeded: 0, running: 0, partial: 0, failed: 0, stale: 0, unknown: 0, paused: 0 },
  rows: [], scheduler: { readable: true, checkedAt: '2026-11-09T12:00:00+08:00', source: 'qinglong', reason: null,
    taskCount: tasks.length, unmappedInterfaces: 0, timezone: 'Asia/Shanghai', tasks,
    instances: [{ taskId: '121', instanceId: 26736, state: 'success', startedAt: '2026-11-09T09:00:00+08:00', finishedAt: '2026-11-09T09:01:00+08:00', exitCode: 0 }] },
})

describe('complete collection probe wire contract', () => {
  it('keeps task exit success separate from incomplete data and preserves exact task identity', () => {
    const value = parseCollectionHealth(body())
    assert.equal(value.scheduler?.tasks[0]?.state, 'succeeded')
    assert.equal(value.scheduler?.tasks[0]?.dataState, 'partial')
    assert.equal(value.scheduler?.tasks[0]?.exitCode, 0)
    assert.equal(value.scheduler?.tasks[0]?.taskId, '121')
    assert.deepEqual(value.scheduler?.tasks[0]?.interfaceIds, ['keyword_rank_daily'])
  })
  it('preserves a failed process without changing its code or fabricating a data verdict', () => {
    const value = parseCollectionHealth(body([task({ state: 'failed', dataState: null, exitCode: 1 })]))
    assert.equal(value.scheduler?.tasks[0]?.state, 'failed')
    assert.equal(value.scheduler?.tasks[0]?.dataState, null)
    assert.equal(value.scheduler?.tasks[0]?.exitCode, 1)
  })
  it('does not fabricate task counts when scheduler is unreadable or an old backend omits the block', () => {
    const raw = body([])
    const value = parseCollectionHealth({ ...raw, scheduler: { ...raw.scheduler, readable: false, taskCount: null, reason: 'unreachable', instances: [] } })
    assert.equal(value.scheduler?.taskCount, null)
    assert.equal(value.scheduler?.reason, 'unreachable')
    const { scheduler: _scheduler, ...old } = raw
    assert.equal(parseCollectionHealth(old).scheduler, null)
  })
  it('rejects duplicate task ids and unknown task/data verdicts rather than displaying green', () => {
    assert.throws(() => parseCollectionHealth(body([task(), task()])))
    assert.throws(() => parseCollectionHealth(body([task({ state: 'done' })])))
    assert.throws(() => parseCollectionHealth(body([task({ dataState: 'complete' })])))
  })
  it('wires task and data columns independently without adding task execution controls', () => {
    const source = readFileSync('src/views/collection/CollectionSchedulerTable.vue', 'utf8')
    assert.match(source, /scheduler\?\.tasks/)
    assert.match(source, /stateText\(row\.state\)/)
    assert.match(source, /stateText\(row\.dataState\)/)
    assert.doesNotMatch(source, /startCollectionRun|requestRun|\/run['"`]/)
    assert.match(t('collection.health.scopeNote'), /青龙/)
    assert.match(t('collection.health.scheduler.note'), /退出码/)
  })
})

it('uses the approved exact Emrank catalogue model and labels the judgement flow Emrank-only', () => {
  assert.equal(JEV_RELAY_PRESET.model, 'typesafe/jev-1.13.0[slow]')
  assert.equal(JEV_RELAY_PRESET.baseUrl, 'https://emrank.tech/v1')
  assert.match(t('jev.quota'), /仅使用 Emrank/)
})
