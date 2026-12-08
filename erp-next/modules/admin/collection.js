// 采集记录 (/collection). Fixed, server-owned collection capabilities (AC-COL-02..10): the browser sends only a
// capability key, windows are resolved server-side, Start is gated with a visible server reason, every start is
// confirmed and a timeout is never reported as a failure (it holds the task and re-checks the status).
import { $, blockCode, button, chip, collectionState, confirmAction, empty, notice, panel, pager, pageSizes, ratio, stateTones, table, text, time, waiting } from './ui.js'
import { send, timeouts } from './api.js'
import { activeCollectionStates, parseCollectionRun, parseCollectionStatus, parseRunHistory } from './parse.js'

const order = ['recentTwoDayAdsSales', 'todaySpSales', 'salesYesterdayToday']
const labels = { recentTwoDayAdsSales: '近两日广告与销售', todaySpSales: '今日 SP 广告', salesYesterdayToday: '销售（昨日/今日）' }
const activePoll = 5000, idlePoll = 60000, holdMs = 60000

export function createCollectionPage(main, read) {
  let snapshot = null, statusError = ''
  let history = null, historyError = ''
  let page = 1, pageSize = 25
  let starting = new Set(), unconfirmed = new Map(), launched = new Map(), startErrors = new Map()
  let selectedRunId = null
  let statusCtrl = null, historyCtrl = null, startCtrl = null
  let statusRev = 0, historyRev = 0, timer = null, alive = false

  function stop() {
    alive = false
    if (timer !== null) clearTimeout(timer)
    timer = null
    statusCtrl?.abort(); historyCtrl?.abort(); startCtrl?.abort()
    statusCtrl = historyCtrl = startCtrl = null
    statusRev += 1; historyRev += 1
    snapshot = null; history = null
    main.replaceChildren()
  }

  const capability = (key) => snapshot?.capabilities.find((item) => item.capabilityKey === key) || null
  const activeRuns = () => {
    const fromStatus = (snapshot?.latestRuns || []).filter((run) => activeCollectionStates.includes(run.state))
    const known = new Set(fromStatus.map((run) => run.runId))
    const held = [...launched.values()].map((entry) => entry.run).filter((run) => activeCollectionStates.includes(run.state) && !known.has(run.runId))
    return [...fromStatus, ...held]
  }
  const latestRun = (key) => launched.get(key)?.run || snapshot?.latestRuns.find((run) => run.capabilityKey === key) || null
  const isUnconfirmed = (key) => unconfirmed.has(key)

  /** The same gate the current store applies: a disabled Start always states the server-owned reason. */
  function startGate(key) {
    if (snapshot === null) return { disabled: true, reason: statusError ? '状态读取失败，无法判断是否可提交' : '正在读取状态' }
    const cap = capability(key)
    if (!cap) return { disabled: true, reason: '服务端未声明该采集能力' }
    if (starting.has(key)) return { disabled: true, reason: '正在提交…' }
    if (cap.activeRunId !== null || activeRuns().some((run) => run.capabilityKey === key)) return { disabled: true, reason: '该能力已有未结束的运行' }
    const held = launched.get(key)
    if (held && activeCollectionStates.includes(held.run.state)) return { disabled: true, reason: '该能力已有未结束的运行' }
    if (isUnconfirmed(key)) return { disabled: true, reason: '上次提交结果未确认，正在复查状态（60 秒内不可重复提交）' }
    if (!cap.available) return { disabled: true, reason: cap.unavailableReason || '服务端未说明不可提交原因' }
    return { disabled: false, reason: null }
  }

  function schedule() {
    if (!alive) return
    if (timer !== null) clearTimeout(timer)
    timer = null
    const busy = activeRuns().length > 0 || unconfirmed.size > 0
    timer = setTimeout(() => refreshStatus().then(schedule), busy ? activePoll : idlePoll)
  }

  const signature = () => (snapshot?.latestRuns || []).map((run) => `${run.runId}:${run.state}`).sort().join('|')

  async function refreshStatus() {
    if (!alive) return
    const rev = ++statusRev
    const before = signature()
    statusCtrl?.abort(); statusCtrl = new AbortController()
    try {
      const raw = await read('/api/collection/status', null, statusCtrl.signal)
      if (rev !== statusRev || !alive) return
      snapshot = parseCollectionStatus(raw)
      statusError = ''
      const now = Date.now()
      const listed = new Set((snapshot.latestRuns || []).map((run) => run.runId))
      for (const [key, entry] of [...launched.entries()]) if (listed.has(entry.run.runId) || now - entry.since > holdMs) launched.delete(key)
      const activeKeys = new Set(activeRuns().map((run) => run.capabilityKey))
      for (const [key, since] of [...unconfirmed.entries()]) if (activeKeys.has(key) || now - since > holdMs) unconfirmed.delete(key)
      if (before !== '' && before !== signature() && history !== null) loadHistory()
    } catch (caught) {
      if (rev !== statusRev || caught.name === 'AbortError') return
      statusError = caught.message
    } finally {
      if (rev === statusRev) render()
    }
  }

  async function loadHistory() {
    const rev = ++historyRev
    historyCtrl?.abort(); historyCtrl = new AbortController()
    historyError = ''
    const request = { page, pageSize }
    try {
      const raw = await read(`/api/collection/runs?page=${request.page}&pageSize=${request.pageSize}`, null, historyCtrl.signal)
      if (rev !== historyRev || !alive) return
      history = parseRunHistory(raw, request)
    } catch (caught) {
      if (rev !== historyRev || caught.name === 'AbortError') return
      historyError = caught.message
    } finally {
      if (rev === historyRev) render()
    }
  }

  async function start(key) {
    if (startGate(key).disabled) return
    if (!confirmAction(`提交采集任务「${labels[key]}」？`, '该操作会触发真实采集，可能消耗供应商额度与费用。只会提交服务端固定的能力键；日期、窗口、命令与任务 ID 均由服务端决定。')) return
    starting.add(key); startErrors.delete(key); render()
    const ctrl = new AbortController(); startCtrl = ctrl
    try {
      const raw = await send('POST', '/api/collection/runs', { capabilityKey: key }, ctrl.signal, timeouts.collectionStart)
      const item = raw === null || raw.item === undefined ? null : raw.item
      const run = item === null ? null : parseCollectionRun(item, 'item')
      if (run !== null && run.capabilityKey === key) launched.set(key, { run, since: Date.now() })
    } catch (caught) {
      if (caught.aborted) return
      // A timeout or a network error leaves the outcome UNKNOWN: hold the task and re-check, never show "failed".
      if (caught.timedOut || caught.status === null || caught.status === undefined) unconfirmed.set(key, Date.now())
      else startErrors.set(key, caught)
    } finally {
      starting.delete(key)
      if (alive) { await refreshStatus(); schedule() }
    }
  }

  function runFacts(run) {
    return table(['项目', '值'], [
      ['运行 ID', $('code', 'adm-mono', run.runId)],
      ['状态', chip(collectionState[run.state] || run.state, stateTones[run.state] || 'muted')],
      ['进度', ratio(run.progress)],
      ['请求时间', time(run.requestedAt)],
      ['开始时间', time(run.startedAt)],
      ['结束时间', time(run.finishedAt)],
      ['服务端窗口', run.window ? `${run.window.start} ~ ${run.window.end}（${run.window.timezone}）` : '服务端未报告'],
      ['错误摘要', run.errorSummary ? text(run.errorSummary) : '无'],
      ['警告', run.warnings.length ? run.warnings.join('；') : '无'],
    ], 'adm-facts')
  }

  function taskCard(key) {
    const cap = capability(key), gate = startGate(key), error = startErrors.get(key), run = latestRun(key)
    const box = panel(labels[key], '服务端固定能力 · 单一数据源')
    const head = $('div', 'adm-row')
    head.append(
      $('span', 'hint', `${text(cap?.label)} · 窗口：${text(cap?.windowDescription)}`),
      cap === null ? chip('未声明', 'muted') : chip(cap.available ? '可提交' : '不可提交', cap.available ? 'ok' : 'warn'),
    )
    if (cap && !cap.available && cap.blockCode) head.append(chip(blockCode[cap.blockCode] || cap.blockCode, 'warn'))
    box.body.append(head)
    box.body.append($('p', 'hint', gate.disabled ? `Start 已禁用：${gate.reason}` : 'Start 可用：仅在显式确认后提交'))
    const startButton = button(starting.has(key) ? '提交中…' : '提交固定采集任务', () => start(key), 'btn primary')
    startButton.disabled = gate.disabled
    const actions = $('div', 'adm-row')
    actions.append(startButton, button('检查状态', refreshStatus))
    box.body.append(actions)
    if (isUnconfirmed(key)) box.body.append(notice('上次提交的结果未确认：任务保持禁用并定时复查状态，不会自动重复提交。', false))
    if (error) box.body.append(notice(`提交未成功：${error.message}${error.code ? `（${error.code}）` : ''}`, true))
    if (run) box.body.append(runFacts(run))
    else box.body.append(empty('暂无运行记录。'))
    return box
  }

  function selectedRun() {
    if (!selectedRunId) return null
    const all = [...(history?.rows || []), ...(snapshot?.latestRuns || [])]
    return all.find((run) => run.runId === selectedRunId) || null
  }

  function render() {
    if (!alive) return
    main.replaceChildren()
    if (statusError && snapshot === null) {
      const box = panel('采集记录', '状态读取失败')
      box.body.append(notice(statusError, true), button('重试状态', refreshStatus))
      main.append(box.node)
      return
    }
    if (snapshot === null) { main.append(waiting('正在读取采集状态…')); return }
    if (snapshot.completeness === 'unavailable') {
      const box = panel('采集记录', '状态不可用')
      box.body.append(notice(`采集状态不可用：${text(snapshot.unavailableReason)}`, true))
      main.append(box.node)
      return
    }
    if (snapshot.backfill?.active) {
      const phase = snapshot.backfill.phase === 'initial60Day' ? '初始 60 天回填' : snapshot.backfill.phase === 'sixMonthBackfill' ? '六个月回填' : '历史回填'
      main.append(notice(`${phase}进行中：${text(snapshot.backfill.description)}（回填期间固定窗口能力可能被阻断）`, false))
    }
    if (statusError) main.append(notice(`状态刷新失败，展示上次结果：${statusError}`, true))
    const tasks = panel('固定采集任务', `状态检查时间 ${time(snapshot.checkedAt)}`)
    for (const key of order) tasks.body.append(taskCard(key).node)
    tasks.body.append($('p', 'hint', '采集提交不等于 ERP 数据变更；回填未完成时不会显示为完成。'))
    main.append(tasks.node)

    const ledger = panel('运行记录', '仅列出已被服务端接受的固定能力运行')
    if (historyError) ledger.body.append(notice(historyError, true), button('重试记录', loadHistory))
    else if (history === null) ledger.body.append(waiting('正在读取运行记录…'))
    else if (history.rows.length === 0) ledger.body.append(empty('没有运行记录。'))
    else {
      ledger.body.append(table(['任务', '状态', '开始', '结束', '错误', '运行 ID'], history.rows.map((run) => [
        labels[run.capabilityKey] || run.capabilityKey,
        chip(collectionState[run.state] || run.state, stateTones[run.state] || 'muted'),
        time(run.startedAt),
        time(run.finishedAt),
        run.errorSummary ? text(run.errorSummary) : '无',
        button(run.runId, () => { selectedRunId = selectedRunId === run.runId ? null : run.runId; render() }, 'btn adm-link'),
      ])))
      ledger.body.append(pager({
        page, pageSize, count: history.count, rowsOnPage: history.rows.length,
        onPage: (next) => { if (next < 1) return; page = next; loadHistory() },
        onSize: (size) => { if (!pageSizes.includes(size)) return; pageSize = size; page = 1; loadHistory() },
      }))
      const run = selectedRun()
      if (run) { const detail = panel('运行详情', run.runId); detail.body.append(runFacts(run)); ledger.body.append(detail.node) }
    }
    ledger.body.append($('p', 'hint', '后端没有单次运行详情接口：详情来自状态快照与运行记录中的同一条记录，不额外请求。'))
    main.append(ledger.node)
  }

  return {
    enter() {
      alive = true
      snapshot = null; history = null; statusError = ''; historyError = ''
      starting = new Set(); unconfirmed = new Map(); launched = new Map(); startErrors = new Map()
      selectedRunId = null; page = 1
      render()
      refreshStatus().then(() => { loadHistory(); schedule() })
    },
    stop,
  }
}
