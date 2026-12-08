// 运行与用量 (/usage). Central runs and consumption of every implemented MCP consumer across projects and sites. Every
// read is local (no provider, no scheduler, no quota). A held answer is shown only while its request signature equals the
// current filters, so a late foreign response is never rendered. Quantities stay in their provider-native unit: no total
// is ever computed across units and an unknown quantity is never counted as zero.
import { $, button, chip, count, empty, field, moduleLabel, note, notice, opsRunState, panel, ratio, select, stateTones, table, text, time, unitLabel, waiting } from './ui.js'
import { query } from './api.js'
import { parseRunsPage, parseSharedOptions, parseUsagePage, siteCodes } from './parse.js'

const runsPage = 50, runsMax = 200, pollMs = 15000
const iso = (date) => date.toISOString().slice(0, 10)
const addDays = (day, delta) => { const date = new Date(`${day}T00:00:00Z`); date.setUTCDate(date.getUTCDate() + delta); return iso(date) }
/** Default daily = last 14 business days; weekly = the Monday 7 weeks before the business date (8 weeks). */
export function usageRange(granularity, businessDate) {
  if (granularity === 'daily') return { from: addDays(businessDate, -13), to: businessDate }
  const weekday = (new Date(`${businessDate}T00:00:00Z`).getUTCDay() + 6) % 7
  return { from: addDays(businessDate, -(weekday + 49)), to: businessDate }
}
export function withinLimits(granularity, from, to, limits) {
  const days = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000)
  if (!Number.isFinite(days) || days < 0) return false
  return granularity === 'daily' ? days < limits.dailyMaxDays : days < limits.weeklyMaxWeeks * 7
}
const emptyFilters = { providerId: '', interfaceId: '', moduleKey: '', projectId: '', siteCode: '', state: '', channel: '', granularity: 'daily', from: '', to: '' }

export function createUsagePage(main, read) {
  let options = null, optionsError = ''
  let tab = 'runs'
  let filters = { ...emptyFilters }
  let runsLimit = runsPage, runs = null, runsKey = '', runsError = ''
  let usage = null, usageKey = '', usageError = ''
  let invalid = []
  let selectedRunId = null
  let ctrl = null, rev = 0, pollTimer = null, polling = false, alive = false

  function stop() {
    alive = false
    if (pollTimer !== null) clearInterval(pollTimer)
    pollTimer = null
    ctrl?.abort(); ctrl = null; rev += 1
    runs = null; usage = null; options = null
    main.replaceChildren()
  }

  const knownInterfaces = () => {
    const ids = []
    for (const provider of options?.providers || []) {
      if (filters.providerId && provider.providerId !== filters.providerId) continue
      for (const id of [provider.interfaceId, ...provider.consumers.map((item) => item.interfaceId)]) if (!ids.includes(id)) ids.push(id)
    }
    return ids
  }
  const consumerModules = () => {
    const list = []
    for (const consumer of options?.consumers || []) if (!list.some((item) => item.moduleKey === consumer.moduleKey)) list.push({ moduleKey: consumer.moduleKey, label: consumer.label })
    return list
  }

  function runsQuery() {
    const states = filters.state === '' ? [] : filters.state === 'open' ? ['pending', 'processing'] : [filters.state]
    return { providerId: filters.providerId || null, interfaceId: filters.interfaceId || null, moduleKey: filters.moduleKey || null, projectId: filters.projectId || null, siteCode: filters.siteCode || null, states, channel: filters.channel || null, limit: Math.min(runsMax, Math.max(1, runsLimit)), offset: 0 }
  }

  function usageQuery() {
    const range = filters.from && filters.to ? { from: filters.from, to: filters.to } : usageRange(filters.granularity, options.businessDate)
    return { providerId: filters.providerId || null, interfaceId: filters.interfaceId || null, moduleKey: filters.moduleKey || null, projectId: filters.projectId || null, siteCode: filters.siteCode || null, granularity: filters.granularity, from: range.from, to: range.to }
  }

  function filterParams(request) {
    return query({ providerId: request.providerId, interfaceId: request.interfaceId, moduleKey: request.moduleKey, projectId: request.projectId, siteCode: request.siteCode, state: request.states?.length ? request.states.join(',') : null, channel: request.channel, limit: request.limit, offset: request.offset, granularity: request.granularity, from: request.from, to: request.to })
  }

  async function loadOptions() {
    const id = ++rev
    ctrl?.abort(); ctrl = new AbortController()
    optionsError = ''
    try {
      const raw = await read('/api/shared-services/options', null, ctrl.signal)
      if (id !== rev || !alive) return
      options = parseSharedOptions(raw)
    } catch (caught) {
      if (id !== rev || caught.name === 'AbortError') return
      optionsError = caught.message
    }
    render()
    if (options) requestCurrent()
  }

  function validate() {
    invalid = []
    if (filters.providerId && !options.providers.some((item) => item.providerId === filters.providerId)) invalid.push(`providerId=${filters.providerId}`)
    if (filters.interfaceId && !knownInterfaces().includes(filters.interfaceId)) invalid.push(`interfaceId=${filters.interfaceId}`)
    if (filters.projectId && !options.projects.some((item) => item.projectId === filters.projectId)) invalid.push(`projectId=${filters.projectId}`)
    if (filters.from || filters.to) {
      const okDate = /^\d{4}-\d{2}-\d{2}$/.test(filters.from) && /^\d{4}-\d{2}-\d{2}$/.test(filters.to)
      if (!okDate || filters.from > filters.to || !withinLimits(filters.granularity, filters.from, filters.to, options.usageLimits)) invalid.push(`from=${filters.from}&to=${filters.to}`)
    }
    return invalid.length === 0
  }

  function requestCurrent() {
    if (!options) return
    if (!validate()) { render(); return }
    if (tab === 'runs') requestRuns()
    else requestUsage()
  }

  async function requestRuns(silent = false) {
    const request = runsQuery()
    const key = JSON.stringify(request)
    if (runsKey !== key) { runs = null; runsError = ''; runsKey = key }
    const id = ++rev
    ctrl?.abort(); ctrl = new AbortController()
    if (!silent) render()
    try {
      const raw = await read(`/api/shared-services/runs${filterParams(request)}`, null, ctrl.signal)
      if (id !== rev || !alive || runsKey !== key) return
      runs = parseRunsPage(raw, request)
      runsError = ''
    } catch (caught) {
      if (id !== rev || caught.name === 'AbortError') return
      runsError = caught.message
    }
    render()
    schedulePoll()
  }

  async function requestUsage() {
    const request = usageQuery()
    const key = JSON.stringify(request)
    if (usageKey !== key) { usage = null; usageError = ''; usageKey = key }
    const id = ++rev
    ctrl?.abort(); ctrl = new AbortController()
    render()
    try {
      const raw = await read(`/api/shared-services/usage${filterParams(request)}`, null, ctrl.signal)
      if (id !== rev || !alive || usageKey !== key) return
      usage = parseUsagePage(raw, request)
      usageError = ''
    } catch (caught) {
      if (id !== rev || caught.name === 'AbortError') return
      usageError = caught.message
    }
    render()
  }

  const hasOpenRun = () => (runs?.runs || []).some((run) => run.state === 'pending' || run.state === 'processing')

  function schedulePoll() {
    if (!alive) return
    if (pollTimer !== null) clearInterval(pollTimer)
    pollTimer = null
    if (tab !== 'runs' || !hasOpenRun()) return
    pollTimer = setInterval(() => {
      if (polling) return
      if (typeof document !== 'undefined' && document.visibilityState && document.visibilityState !== 'visible') return
      polling = true
      requestRuns(true).finally(() => { polling = false })
    }, pollMs)
  }

  function setFilters(next) {
    filters = { ...filters, ...next }
    selectedRunId = null
    if (next.providerId !== undefined) filters.interfaceId = ''
    if (next.projectId !== undefined) filters.siteCode = ''
    if (next.granularity !== undefined) { filters.from = ''; filters.to = '' }
    requestCurrent()
  }

  function chips() {
    const list = []
    const provider = options?.providers.find((item) => item.providerId === filters.providerId)
    if (filters.providerId) list.push(['providerId', provider?.name || filters.providerId])
    if (filters.interfaceId) list.push(['interfaceId', filters.interfaceId])
    if (filters.moduleKey) list.push(['moduleKey', consumerModules().find((item) => item.moduleKey === filters.moduleKey)?.label || filters.moduleKey])
    if (filters.projectId) {
      const project = options?.projects.find((item) => item.projectId === filters.projectId)
      list.push(['projectId', project ? `${project.name}${project.active ? '' : '（已移除）'}` : filters.projectId])
    }
    if (filters.siteCode) list.push(['siteCode', filters.siteCode])
    if (filters.state) list.push(['state', filters.state === 'open' ? '未完成' : opsRunState[filters.state] || filters.state])
    if (filters.channel) list.push(['channel', filters.channel === 'manual' ? '手动' : '定时'])
    if (filters.granularity !== 'daily') list.push(['granularity', '按周'])
    if (filters.from) list.push(['from', `${filters.from} ~ ${filters.to}`])
    return list
  }

  function filterBar() {
    const form = $('form', 'filters adm-filters')
    const provider = select([['', '全部数据源'], ...(options?.providers || []).map((item) => [item.providerId, item.name])], filters.providerId, () => setFilters({ providerId: provider.value }))
    const interfaces = knownInterfaces()
    const interfaceSelect = select([['', '全部接口'], ...interfaces.map((id) => [id, id])], filters.interfaceId, () => setFilters({ interfaceId: interfaceSelect.value }))
    const moduleSelect = select([['', '全部模块'], ...consumerModules().map((item) => [item.moduleKey, `${item.label}（${moduleLabel[item.moduleKey] || item.moduleKey}）`])], filters.moduleKey, () => setFilters({ moduleKey: moduleSelect.value }))
    const projectSelect = select([['', '全部项目'], ...(options?.projects || []).map((item) => [item.projectId, `${item.name}${item.active ? '' : '（已移除）'}`])], filters.projectId, () => setFilters({ projectId: projectSelect.value }))
    const project = options?.projects.find((item) => item.projectId === filters.projectId)
    const sites = project ? project.sites.map((item) => [item.siteCode, item.label]) : siteCodes.map((code) => [code, code])
    const siteSelect = select([['', '全部站点'], ...sites], filters.siteCode, () => setFilters({ siteCode: siteSelect.value }))
    form.append(field('数据源', provider), field('接口', interfaceSelect), field('模块', moduleSelect), field('项目', projectSelect), field('站点', siteSelect))
    if (tab === 'runs') {
      const stateSelect = select([['', '全部状态'], ['open', '未完成'], ...['pending', 'processing', 'completed', 'failed', 'stopped'].map((state) => [state, opsRunState[state]])], filters.state, () => setFilters({ state: stateSelect.value }))
      const channelSelect = select([['', '全部通道'], ['manual', '手动'], ['schedule', '定时']], filters.channel, () => setFilters({ channel: channelSelect.value }))
      form.append(field('状态', stateSelect), field('通道', channelSelect))
    } else {
      const granularitySelect = select([['daily', '按日'], ['weekly', '按周']], filters.granularity, () => setFilters({ granularity: granularitySelect.value }))
      const from = $('input'); from.type = 'date'; from.value = filters.from
      const to = $('input'); to.type = 'date'; to.value = filters.to
      const apply = $('button', 'btn', '应用区间')
      apply.type = 'button'
      apply.addEventListener('click', () => {
        if (from.value === '' && to.value === '') { setFilters({ from: '', to: '' }); return }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(from.value) || !/^\d{4}-\d{2}-\d{2}$/.test(to.value) || from.value > to.value) { invalid = [`from=${from.value}&to=${to.value}`]; render(); return }
        if (!withinLimits(filters.granularity, from.value, to.value, options.usageLimits)) { invalid = [`区间超出上限：按日 ≤ ${options.usageLimits.dailyMaxDays} 天 / 按周 ≤ ${options.usageLimits.weeklyMaxWeeks} 周`]; render(); return }
        setFilters({ from: from.value, to: to.value })
      })
      form.append(field('粒度', granularitySelect), field('起', from), field('止', to), apply)
      form.append(button('使用默认区间', () => setFilters({ from: '', to: '' })))
    }
    form.append(button('清除筛选', () => { filters = { ...emptyFilters, granularity: filters.granularity }; selectedRunId = null; requestCurrent() }))
    return form
  }

  function runsTable() {
    const box = panel('运行记录', `最近窗口 ${runsLimit} 条 · 后端上限 ${runsMax}`)
    if (runsError) { box.body.append(notice(runsError, true), button('重试', () => requestRuns())); return box }
    if (runs === null) { box.body.append(waiting('正在读取运行记录…')); return box }
    if (runs.runs.length === 0) { box.body.append(empty(chips().length ? '当前筛选没有运行记录。' : '该范围没有运行记录。')); return box }
    box.body.append(table(['状态', '模块', '项目', '站点', '通道', '数据源/接口', '请求', '开始', '结束', '错误'], runs.runs.map((run) => [
      button(opsRunState[run.state] || run.state, () => { selectedRunId = selectedRunId === run.runId ? null : run.runId; render() }, 'btn adm-link'),
      moduleLabel[run.moduleKey] || run.moduleKey,
      `${text(run.projectName)}（${run.projectId}）${run.projectActive ? '' : ' · 已移除'}`,
      `${run.siteCode}${run.siteActive ? '' : ' · 已停用'}`,
      run.channel === 'manual' ? '手动' : '定时',
      `${text(run.providerId)} / ${text(run.interfaceId)}`,
      time(run.requestedAt),
      time(run.startedAt),
      time(run.finishedAt),
      run.errorCode || run.errorMessage ? `${run.errorCode || ''} ${run.errorMessage || ''}`.trim() : '无',
    ])))
    if (runs.hasMore) box.body.append(runsLimit >= runsMax ? note(`已到单次读取上限 ${runsMax} 条。`) : button('加载更多', () => { runsLimit = Math.min(runsMax, runsLimit + runsPage); requestRuns() }))
    const run = runs.runs.find((item) => item.runId === selectedRunId)
    if (run) {
      const detail = panel('运行详情', run.runId)
      detail.body.append(table(['项目', '值'], [
        ['模块 / 通道', `${moduleLabel[run.moduleKey] || run.moduleKey} · ${run.channel}`],
        ['状态', chip(opsRunState[run.state] || run.state, stateTones[run.state] || 'muted')],
        ['服务端窗口', run.resolvedWindow ? `${run.resolvedWindow.from} ~ ${run.resolvedWindow.to}` : '客户端未计算窗口'],
        ['请求周数', run.requestedWeeks],
        ['进度', ratio(run.progress)],
        ['错误码 / 说明', `${text(run.errorCode)} ${text(run.errorMessage)}`],
        ['缺周', run.missingWeeks.length ? run.missingWeeks.map((week) => `${week.periodFrom}~${week.periodTo}`).join('、') : '未报告'],
        ['备注', run.notes.length ? run.notes.join('；') : '无'],
      ], 'adm-facts'))
      box.body.append(detail.node)
    }
    if (hasOpenRun()) box.body.append(note('存在未完成运行：每 15 秒重新读取本地运行记录（不触发采集）。'))
    return box
  }

  function usageGroups() {
    const groups = new Map()
    for (const row of usage.rows) {
      const key = `${row.providerId}::${row.unit}`
      if (!groups.has(key)) groups.set(key, { providerId: row.providerId, unit: row.unit, unitLabel: row.unitLabel, rows: [] })
      groups.get(key).rows.push(row)
    }
    return [...groups.values()]
  }

  function usageTable() {
    const box = panel('用量明细', `已应用区间 ${usage.appliedFrom} ~ ${usage.appliedTo}（${usage.granularity === 'daily' ? '按日' : '按周'}）`)
    box.body.append(note('用量按供应商原生单位分列：不同单位不相加；quantity 为 null 表示计费未知，不作为 0 处理。'))
    if (usage.rows.length === 0) { box.body.append(empty(chips().length ? '当前筛选没有用量记录。' : '该区间没有用量记录。')); return box }
    for (const group of usageGroups()) {
      const known = group.rows.every((row) => row.quantity !== null && row.chargeState !== 'unknown')
      const sum = known ? group.rows.reduce((total, row) => total + Number(row.quantity), 0) : null
      const section = $('section', 'adm-group')
      section.append($('h3', '', `${text(options.providers.find((item) => item.providerId === group.providerId)?.name || group.providerId)} · ${unitLabel[group.unit] || group.unitLabel}`))
      section.append($('p', 'hint', sum === null ? '本组存在未知计费或未知数量：不计算合计。' : `同单位合计 ${new Intl.NumberFormat('en-US').format(sum)} ${group.unit}`))
      section.append(table(['周期', '项目', '站点', '模块', '接口', '计费状态', '数量', '尝试', '发送', '失败', '未发送'], group.rows.map((row) => [
        row.periodStart === row.periodEnd ? row.periodStart : `${row.periodStart} ~ ${row.periodEnd}`,
        `${text(row.projectName)}（${row.projectId}）${row.projectActive ? '' : ' · 已移除'}`,
        `${row.siteCode}${row.siteActive ? '' : ' · 已停用'}`,
        moduleLabel[row.moduleKey] || row.moduleKey,
        row.interfaceId,
        row.chargeState === 'confirmed' ? '已确认' : row.chargeState === 'estimated' ? '估算' : row.chargeState === 'notCharged' ? '未计费' : '未知',
        row.quantity === null ? '未知' : row.quantity,
        row.attempts,
        row.sentRequests,
        row.failedSends,
        row.notSentAttempts,
      ])))
      const notes = group.rows.flatMap((row) => row.notes)
      if (notes.length) section.append(note(`备注：${notes.join('；')}`))
      box.body.append(section)
    }
    return box
  }

  function render() {
    if (!alive) return
    main.replaceChildren()
    if (optionsError) { const box = panel('运行与用量', '读取失败'); box.body.append(notice(optionsError, true), button('重试', loadOptions)); main.append(box.node); return }
    if (!options) { main.append(waiting('正在读取服务与用量选项…')); return }
    const head = panel('运行与用量', `业务日期 ${options.businessDate} · 时区 ${options.businessTimeZone}`)
    const tabs = $('div', 'seg')
    for (const [key, label] of [['runs', '运行记录'], ['usage', '用量']]) {
      const node = button(label, () => { tab = key; selectedRunId = null; render(); requestCurrent() })
      node.setAttribute('aria-pressed', String(tab === key))
      tabs.append(node)
    }
    head.body.append(tabs)
    if (invalid.length) head.body.append(notice(`筛选值无效已忽略：${invalid.join('、')}`, true))
    head.body.append(filterBar())
    const chipsList = chips()
    if (chipsList.length) {
      const row = $('div', 'adm-row')
      for (const [key, label] of chipsList) row.append(button(`× ${label}`, () => setFilters(key === 'granularity' ? { granularity: 'daily' } : key === 'from' ? { from: '', to: '' } : { [key]: '' }), 'adm-chip is-muted'))
      head.body.append(row)
    }
    main.append(head.node)
    if (tab === 'runs') main.append(runsTable().node)
    else if (usageError) main.append(notice(usageError, true), button('重试用量', requestUsage))
    else if (usage === null) main.append(waiting('正在读取用量明细…'))
    else main.append(usageTable().node)
    if (tab === 'usage') main.append(note('用量读取为本地事实表读取：不查询供应商余额、不触发调度、不占用额度。'))
  }

  return {
    enter() {
      alive = true
      options = null; optionsError = ''
      tab = 'runs'; filters = { ...emptyFilters }; runsLimit = runsPage
      runs = null; usage = null; runsKey = ''; usageKey = ''; runsError = ''; usageError = ''
      invalid = []; selectedRunId = null
      render()
      loadOptions()
    },
    stop,
  }
}
