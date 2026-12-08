// 运营大盘: project/site scoped market traffic, Top100, keyword and competitor monitoring.
// Reads are local API reads; every write/collection goes through an explicit confirmation gate.
import {
  $, btn, chip, card, noticeEl, emptyEl, field, selectEl, textInput, checkInput, tableEl, pagerEl, openDialog, num, count,
  money, lineChart, confirmDialog, gateText, send, writeNamespace, readSearch, nsGet, isIsoDate, addDays, api, DASH, UNKNOWN,
} from './common.js'
import {
  baselineCandidates, isComparable, moverDeltaText, moverEntry, moverRankText, movementCell,
  movementIndex, previousBusinessDay, rankMovers, sameRankIdentity, snapshotMeta, sortByRank,
} from './top100.js'
import { EXPORT_DATE_PRESETS, buildExportSheet, exportFileName, exportQueryRanges, exportRange, renderPages } from './rank-export.js'
export const SITE_CODES = ['UK', 'DE', 'FR', 'IT', 'ES']
export const MODULES = [['marketTraffic', '市场流量'], ['top100', 'Top100'], ['keywordMonitoring', '关键词监控'], ['competitorMonitoring', '竞品监控'], ['ownedAsin', '自有 ASIN']]
export const WEEK_WINDOWS = [5, 13, 26, 52]
export const RUN_STATE = { pending: '排队中', processing: '处理中', completed: '已完成', failed: '失败', stopped: '已停止' }
export const keywordDefaults = () => ({ asins: [], keywords: [], enabled: true, enabledPairs: [], providerId: 'sorftime-legacy' })
export const decodeOps = search => {
  const params = readSearch(search)
  const weeks = Number(nsGet(params, 'ops', 'weeks'))
  return { projectId: nsGet(params, 'ops', 'project') || '', siteCode: nsGet(params, 'ops', 'site') || '', moduleKey: nsGet(params, 'ops', 'module') || '', weeks: WEEK_WINDOWS.includes(weeks) ? weeks : 5 }
}
export const encodeOps = state => ({ project: state.projectId, site: state.siteCode, module: state.moduleKey, weeks: state.weeks })
const lines = text => [...new Set(String(text || '').split(/[\r\n,;\t，；]+/).map(value => value.trim()).filter(Boolean))]
const period = week => `${week.periodFrom} ~ ${week.periodTo}`
const metricCell = (metric, kind = 'count') => {
  if (!metric) return DASH
  if (metric.state === 'missing') return DASH
  if (metric.state === 'zero') return '0'
  if (metric.state === 'unknown') return UNKNOWN
  return kind === 'rank' ? `#${count(metric.value)}` : count(metric.value)
}
const top100Provider = id => id === 'sellersprite' ? 'SellerSprite' : id === 'sorftime-legacy' ? 'Sorftime' : id
const statusText = status => ({ available: '有数据', disabled: '已停用', noData: '无数据' }[status] || status)

export function createOperations(main, read) {
  const request = api(read)
  let active = false, options = null, optionError = '', optionController = null
  let projectId = '', siteCode = '', moduleKey = '', weeks = 5, notices = []
  let scope = null, scopeError = '', scopeController = null, scopeRevision = 0, scopeTimer = null
  let traffic = null, trafficError = '', trafficPhase = 'idle', trafficController = null, trafficRevision = 0, trafficMetric = 'searchVolume', trafficProvider = null, trafficSelected = []
  let topConfig = null, topConfigError = '', topSnapshotList = null, topSnapshot = null, topCompare = null, topError = '', topController = null, topRevision = 0, topFilters = { mode: 'today', date: '', from: '', to: '' }, topCategory = '', topProvider = '', topOffset = 0, topSelectedId = '', topCompareId = '', topComparePhase = 'idle', topCompareNote = '', topCompareSeq = 0, topPoll = null
  let keywordState = null, keywordMatrix = null, keywordError = '', keywordQuery = { keyword: '', position: 'or', mode: 'auto', start: '', end: '' }, keywordSettingsDraft = null, keywordController = null, keywordRevision = 0, keywordPairs = null, keywordSaveBusy = false, keywordExportController = null
  let keywordExportOptions = { preset: 'current', allKeywords: true, enabledPairsOnly: true, allSites: false }
  let competitorState = null, competitorProducts = null, competitorPrevious = null, competitorError = '', competitorDate = '', competitorDraft = null, competitorController = null, competitorRevision = 0
  let dialogs = []

  const project = () => (options?.projects || []).find(item => item.projectId === projectId) || null
  const projectSites = item => SITE_CODES.filter(code => (item?.sites || []).some(site => site.siteCode === code))
  const moduleInfo = () => (options?.modules || []).find(item => item.moduleKey === moduleKey) || null
  const implemented = key => (options?.modules || []).find(item => item.moduleKey === key)?.state === 'implemented'
  const save = () => writeNamespace('ops', encodeOps({ projectId, siteCode, moduleKey, weeks }), true)
  const scopeRef = () => (projectId && siteCode ? { projectId, siteCode } : null)
  const gate = async (title, message) => { if (!(await confirmDialog({ title, message: `${gateText()}\n\n${message}`, confirm: '确认执行' }))) return false; return true }

  async function loadOptions() {
    optionController?.abort(); optionController = new AbortController()
    try { options = await request.get('/api/operations/options', {}, optionController.signal); optionError = '' }
    catch (caught) { if (caught.name !== 'AbortError') optionError = caught.message }
    if (!active) return
    if (options && !projectId) {
      const url = decodeOps(typeof location === 'undefined' ? '' : location.search)
      const wanted = options.projects.find(item => item.projectId === url.projectId)
      const first = wanted || options.projects[0]
      if (!wanted && url.projectId) notices.push(`URL 项目 ${url.projectId} 不存在；已使用第一个项目`)
      projectId = first?.projectId || ''
      const sites = projectSites(first)
      const target = sites.includes(url.siteCode) ? url.siteCode : sites[0]
      siteCode = target || ''
      const known = MODULES.some(([key]) => key === url.moduleKey)
      moduleKey = known ? url.moduleKey : 'marketTraffic'
      weeks = url.weeks
      const allowed = options.weeksWindow.allowed
      if (!allowed.includes(weeks)) weeks = allowed.includes(options.weeksWindow.default) ? options.weeksWindow.default : allowed[0] || 5
      save()
    }
    startScope()
  }
  function selectProject(next) {
    projectId = next
    const sites = projectSites(project())
    siteCode = sites[0] || ''
    save(); resetScoped(); startScope()
  }
  function selectSite(next) { siteCode = next; save(); resetScoped(); startScope() }
  function selectModule(next) { moduleKey = next; save(); resetScoped(); render() }
  function selectWeeks(next) { weeks = next; save(); loadTraffic() }
  function resetScoped() {
    stopPolling()
    if (topPoll !== null) clearTimeout(topPoll); topPoll = null
    keywordExportController?.abort(); keywordExportController = null
    scopeController?.abort(); scopeRevision += 1; scope = null; scopeError = ''
    trafficController?.abort(); trafficRevision += 1; traffic = null; trafficError = ''; trafficPhase = 'idle'
    topController?.abort(); topRevision += 1; topConfig = null; topSnapshotList = null; topSnapshot = null; topCompare = null; topError = ''; topSelectedId = ''; topCompareId = ''; topComparePhase = 'idle'; topCompareNote = ''
    keywordController?.abort(); keywordRevision += 1; keywordState = null; keywordMatrix = null; keywordError = ''; keywordPairs = null
    competitorController?.abort(); competitorRevision += 1; competitorState = null; competitorProducts = null; competitorPrevious = null; competitorError = ''
    for (const dialog of dialogs) dialog.close()
    dialogs = []
  }
  function startScope() {
    resetScoped()
    if (!implemented(moduleKey) || !scopeRef()) { render(); return }
    if (moduleKey === 'marketTraffic') { loadScope(); loadTraffic() }
    if (moduleKey === 'top100') loadTop100()
    if (moduleKey === 'keywordMonitoring') loadKeyword()
    if (moduleKey === 'competitorMonitoring') loadCompetitor()
    render()
  }
  const pageVisible = () => typeof document === 'undefined' || document.visibilityState === undefined || document.visibilityState === 'visible'
  function stopPolling() { if (scopeTimer !== null) clearTimeout(scopeTimer); scopeTimer = null }
  /** Bounded run polling: only while a run is open and the page is visible; one pending timer at most. */
  function pollScope() { if (scopeTimer !== null) return; scopeTimer = setTimeout(() => { scopeTimer = null; if (pageVisible()) loadScope(true); else pollScope() }, 15000) }
  async function loadScope(silent = false) {
    const current = scopeRef()
    if (!current) return
    scopeController?.abort(); scopeRevision += 1
    const id = scopeRevision
    scopeController = new AbortController()
    if (!silent) { scopeError = '' }
    try {
      const raw = await request.get(`/api/operations/scopes/${encodeURIComponent(current.projectId)}/${encodeURIComponent(current.siteCode)}`, {}, scopeController.signal)
      if (id !== scopeRevision || !active) return
      scope = raw.scope
      if (scope.unavailableReason) notices.push(scope.unavailableReason)
      const openRun = scope.openRun
      if (openRun) pollScope()
    } catch (caught) {
      if (id !== scopeRevision || caught.name === 'AbortError') return
      scopeError = caught.message
    }
    render()
  }
  const canQuery = () => !!scope && scope.primaryProviderId !== null && (scope.keywords || []).filter(keyword => keyword.removedAt === null).length > 0
  async function loadTraffic() {
    const current = scopeRef()
    trafficController?.abort(); trafficRevision += 1
    if (!current || !scope || !canQuery()) { traffic = null; trafficPhase = 'idle'; render(); return }
    const id = trafficRevision
    trafficController = new AbortController()
    trafficPhase = 'loading'; trafficError = ''; traffic = null
    render()
    const keywords = (scope.keywords || []).filter(keyword => keyword.removedAt === null).slice(0, options.maxActiveKeywords).map(keyword => keyword.keywordId)
    try {
      const raw = await request.post('/api/operations/market-traffic/query', { ...current, keywordIds: keywords, weeks }, trafficController.signal)
      if (id !== trafficRevision || !active) return
      if (raw.queryEcho?.projectId !== undefined && (raw.queryEcho.projectId !== current.projectId || raw.queryEcho.siteCode !== current.siteCode)) throw new Error('响应范围与请求不一致')
      const requested = new Set(keywords)
      if ((raw.series || []).some(series => !requested.has(series.keywordId))) throw new Error('响应包含未请求的关键词序列')
      traffic = raw; trafficPhase = 'success'
      trafficSelected = trafficSelected.filter(keywordId => requested.has(keywordId)).slice(0, 8)
      if (!trafficSelected.length) trafficSelected = (raw.series || []).slice(0, 4).map(series => series.keywordId)
    } catch (caught) {
      if (id !== trafficRevision || caught.name === 'AbortError') return
      trafficError = caught.message; trafficPhase = 'error'
    }
    render()
  }
  async function refreshDispatch(label, path, body, after) {
    if (!(await gate(`立即刷新 · ${label}`, '只针对当前项目 + 站点的当前模块；服务端会自行校验额度与并发。'))) return
    try {
      const raw = await request.post(path, body, undefined)
      notices.push(`${label}：请求已受理${raw?.run?.runId ? `（运行 ${raw.run.runId}）` : ''}；状态以列表/运行记录为准`)
      after?.(raw)
    } catch (caught) {
      notices.push(`${label}结果未知或失败：${caught.message}；不会自动重发，请核对运行记录`)
    }
    startScope()
  }
  async function write(label, method, path, body, reload) {
    if (!(await gate(label, '这是配置写入；成功后重新读取当前范围。'))) return
    try { await send(method, path, body); notices.push(`${label}：已保存`); await reload?.() }
    catch (caught) { notices.push(`${label}失败：${caught.message}`) }
    render()
  }

  // ---------------------------------------------------------------- market traffic
  function marketPanel(root) {
    const { root: box, body } = card('市场流量', `关键词周搜索量与排名；窗口 ${weeks} 周（业务时区 ${options?.businessTimeZone || 'Asia/Shanghai'}）`)
    const strip = $('div', 'na-ribbon')
    if (scope) {
      strip.append(chip(`${scope.projectName} · ${scope.siteLabel}`), chip(`主数据源 ${scope.provider?.name || '未选择'}`, scope.provider ? 'muted' : 'warn'), chip(`活跃关键词 ${scope.readiness.activeKeywords}/${options.maxActiveKeywords}`, 'muted'), chip(`凭证 active ${scope.credentials?.active ?? 0}`, scope.credentials?.active ? 'muted' : 'warn'), chip(`最新周 ${scope.latestAvailableWeek ? period(scope.latestAvailableWeek) : UNKNOWN}`, 'muted'), chip(`已存 ${scope.storedWeeks} 周`, 'muted'), chip(`最近运行 ${scope.lastRun ? RUN_STATE[scope.lastRun.state] || scope.lastRun.state : '无'}`, 'muted'))
    }
    const weeksSelect = selectEl({ options: (options?.weeksWindow.allowed?.length ? options.weeksWindow.allowed : WEEK_WINDOWS).map(value => ({ value: String(value), label: `${value} 周` })), value: String(weeks), onChange: () => selectWeeks(Number(weeksSelect.value)) })
    strip.append(field('窗口', weeksSelect))
    const refresh = btn('立即刷新', () => refreshDispatch('市场流量', '/api/operations/runs', { ...scopeRef(), moduleKey: 'marketTraffic' }), 'btn')
    refresh.disabled = !scope?.readiness.ready || !!scope?.openRun || !!scope?.dispatchBlock
    refresh.setAttribute('title', scope?.dispatchBlock ? `刷新被阻止：${scope.dispatchBlock.blockCode}` : scope?.readiness?.ready ? '确认后派发一次采集' : '范围未就绪')
    strip.append(refresh, btn('设置与关键词', () => setupDrawer()))
    body.append(strip)
    if (scopeError) body.append(noticeEl(scopeError, 'error'), btn('重试范围', () => loadScope()))
    if (!scope && !scopeError) { body.append(noticeEl('正在读取范围…', 'warn')); root.append(box.root); return }
    if (scope && scope.dataLayer === 'unavailable') body.append(noticeEl(`数据层不可用：${scope.unavailableReason || UNKNOWN}`, 'error'))
    if (scope?.metricFamilies?.length) body.append($('p', 'hint', `指标族：${scope.metricFamilies.map(family => `${family.family}（${family.state}${family.unit ? ` · ${family.unit}` : ''}）`).join('；')}`))
    if (!canQuery()) body.append(noticeEl('未就绪：需要关键词、主数据源与可用凭证；不展示替代数据', 'warn'))
    else if (trafficError) body.append(noticeEl(trafficError, 'error'), btn('重试流量', loadTraffic))
    else if (trafficPhase === 'loading') body.append(noticeEl('正在读取市场流量…', 'warn'))
    else if (traffic) {
      if (traffic.completeness !== 'complete') body.append(noticeEl(`覆盖：${traffic.coveredWeeks}/${traffic.expectedWeeks} 周；缺 ${traffic.missingWeeks.length} 周${traffic.unavailableReason ? `；${traffic.unavailableReason}` : ''}`, traffic.completeness === 'unavailable' ? 'error' : 'warn'))
      const seg = $('div', 'seg')
      for (const [key, label] of [['searchVolume', '搜索量'], ['rank', '排名']]) seg.append(Object.assign(btn(label, () => { trafficMetric = key; render() }), { 'aria-pressed': String(key === trafficMetric) }))
      body.append(seg)
      const weeksAxis = traffic.weeks || []
      const provider = trafficProvider || traffic.providerId || traffic.series[0]?.providerId || null
      const series = traffic.series.filter(item => item.providerId === provider && trafficSelected.includes(item.keywordId))
      if (series.length) {
        const colors = ['#4f46e5', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#14b8a6', '#f97316']
        body.append(lineChart({
          dates: weeksAxis.map(week => week.periodFrom),
          series: series.map((item, index) => ({ name: item.keywordText, color: colors[index % colors.length], values: weeksAxis.map(week => { const point = item.points.find(entry => entry.periodFrom === week.periodFrom); const metric = trafficMetric === 'rank' ? point?.rank : point?.searchVolume; return metric && metric.state === 'present' ? Number(metric.value) : null }) })),
          aria: `市场流量${trafficMetric === 'rank' ? '排名' : '搜索量'}趋势，缺周断线`,
        }))
      }
      const head = [['关键词', ...weeksAxis.map(week => ({ text: week.periodFrom.slice(5), title: period(week) }))]]
      const rows = traffic.series.map(item => {
        const cells = [{ node: (() => { const node = $('span', 'na-product'); node.append($('strong', '', item.keywordText), $('span', 'na-sub', item.providerId)); return node })() }]
        for (const week of weeksAxis) {
          const point = item.points.find(entry => entry.periodFrom === week.periodFrom)
          cells.push({ text: `${metricCell(point?.searchVolume, 'count')}${point?.rank ? ` / #${count(point.rank.value)}` : ''}`, cls: 'na-num' })
        }
        return cells
      })
      body.append(tableEl({ head, rows, cls: 'metrics-table', caption: '每周搜索量与排名' }))
      const picker = $('div', 'na-groups')
      for (const item of traffic.series) picker.append(checkInput({ checked: trafficSelected.includes(item.keywordId), label: item.keywordText, onChange: checked => { trafficSelected = checked ? [...trafficSelected, item.keywordId].slice(0, 8) : trafficSelected.filter(id => id !== item.keywordId); render() } }))
      body.append($('p', 'hint', '选择最多 8 条序列绘图；未知与缺周不补 0'), picker)
      if (traffic.warnings?.length) body.append(noticeEl(`警告：${traffic.warnings.join('；')}`, 'warn'))
    }
    root.append(box.root)
  }

  function setupDrawer() {
    if (!scope) return
    const dialog = openDialog({ title: '范围设置 · 关键词与主数据源', onClose: () => { dialogs = dialogs.filter(item => item !== dialog); render() } })
    dialogs.push(dialog)
    const area = $('textarea', 'na-textarea'); area.rows = 5
    area.value = (scope.keywords || []).filter(keyword => keyword.removedAt === null).map(keyword => keyword.keyword).join('\n')
    const provider = selectEl({ options: (options.providers || []).map(item => ({ value: item.providerId, label: `${item.name}（${item.state}）` })), value: scope.primaryProviderId || '' })
    dialog.body.append($('p', 'hint', `活跃关键词上限 ${options.maxActiveKeywords}；每行一个。主数据源来自全局服务密钥，凭证只显示计数。`), area, field('主数据源', provider))
    dialog.foot.append(
      btn('保存关键词', () => write('关键词保存', 'POST', `/api/operations/scopes/${encodeURIComponent(scope.projectId)}/${encodeURIComponent(scope.siteCode)}/keywords`, { keywords: lines(area.value) }, async () => { dialog.close(); await loadScope() })),
      btn('设为主数据源', () => { if (provider.value) write('主数据源', 'POST', `/api/operations/scopes/${encodeURIComponent(scope.projectId)}/${encodeURIComponent(scope.siteCode)}/primary-provider`, { providerId: provider.value }, async () => { dialog.close(); await loadScope() }) }),
    )
    const list = $('div', 'na-keyword-list')
    for (const keyword of (scope.keywords || []).filter(entry => entry.removedAt === null)) {
      const row = $('span', 'na-chip')
      row.append($('span', '', keyword.keyword), btn('移除', () => write('移除关键词', 'DELETE', `/api/operations/keywords/${encodeURIComponent(keyword.keywordId)}`, undefined, async () => { dialog.close(); await loadScope() }), 'na-sort'))
      list.append(row)
    }
    dialog.body.append($('h3', 'na-panel-title', '当前关键词'), list)
  }

  // ---------------------------------------------------------------- Top100
  const topConfigPath = current => `/api/operations/top100/config/${encodeURIComponent(current.projectId)}/${encodeURIComponent(current.siteCode)}`
  const topSnapshotPath = snapshotId => `/api/operations/top100/snapshots/${encodeURIComponent(snapshotId)}`
  const topSnapshotQuery = (current, extra = {}) => ({
    ...current,
    date: topFilters.mode === 'today' ? null : topFilters.mode === 'date' ? topFilters.date : null,
    from: topFilters.mode === 'range' ? topFilters.from : null,
    to: topFilters.mode === 'range' ? topFilters.to : null,
    categoryConfigId: topCategory || null,
    providerId: topProvider || null,
    limit: 20,
    offset: topOffset,
    ...extra,
  })
  async function loadTop100() {
    const current = scopeRef()
    if (!current) return
    topController?.abort(); topRevision += 1
    const id = topRevision
    topController = new AbortController()
    topError = ''
    render()
    try {
      const rawConfig = await request.get(topConfigPath(current), {}, topController.signal)
      if (id !== topRevision || !active) return
      topConfig = rawConfig?.config || null
      const page = await request.get('/api/operations/top100/snapshots', topSnapshotQuery(current), topController.signal)
      if (id !== topRevision || !active) return
      if (page.queryEcho && (page.queryEcho.projectId !== current.projectId || page.queryEcho.siteCode !== current.siteCode)) throw new Error('快照响应范围与请求不一致')
      topSnapshotList = page
      const list = page.snapshots || []
      if (topSelectedId && !list.some(item => item.snapshotId === topSelectedId)) topSelectedId = ''
      if (!topSelectedId) {
        const preferred = topConfig?.lastSnapshot?.snapshotId
        topSelectedId = preferred && list.some(item => item.snapshotId === preferred) ? preferred : (list[0]?.snapshotId || '')
      }
      if (topSelectedId) await loadTop100Snapshot(topSelectedId, id)
      else { topSnapshot = null; topCompare = null; topComparePhase = 'idle'; topCompareNote = '' }
      pollTop100()
    } catch (caught) {
      if (id !== topRevision || caught.name === 'AbortError') return
      topError = caught.message
    }
    render()
  }
  /** Detail is loaded through the published snapshot object; the wrapper is never mistaken for the snapshot. */
  async function loadTop100Snapshot(snapshotId, revision = topRevision) {
    const raw = await request.get(topSnapshotPath(snapshotId), {}, topController?.signal)
    if (revision !== topRevision || !active) return
    topSnapshot = raw?.snapshot || null
    const current = scopeRef()
    if (topSnapshot && current && ((topSnapshot.projectId && topSnapshot.projectId !== current.projectId) || (topSnapshot.siteCode && topSnapshot.siteCode !== current.siteCode))) {
      topError = '快照范围与当前项目/站点不一致，已拒绝展示'
      topSnapshot = null
    }
    topSelectedId = topSnapshot?.snapshotId || ''
    topCompare = null
    topComparePhase = topSnapshot ? 'loading' : 'idle'
    topCompareNote = ''
    render()
    if (topSnapshot) await resolveTopCompare(topSnapshot, revision)
  }
  /**
   * Baseline of the selected snapshot: the explicitly chosen snapshot (same identity + complete) or the latest
   * complete snapshot of exactly the previous business day with the same category/source/interface/rank kind.
   */
  async function resolveTopCompare(snapshot, revision) {
    const current = scopeRef()
    if (!current) return
    const seq = ++topCompareSeq
    const still = () => revision === topRevision && seq === topCompareSeq && active && topSelectedId === snapshot.snapshotId
    try {
      if (!isComparable(snapshot)) {
        if (!still()) return
        topComparePhase = 'notComparable'
        topCompareNote = '当日快照不完整（行数与元数据不一致），不宣称任何排名变化'
        render()
        return
      }
      if (topCompareId) {
        const raw = await request.get(topSnapshotPath(topCompareId), {}, topController?.signal)
        if (!still()) return
        const detail = raw?.snapshot || null
        if (!detail || !sameRankIdentity(detail, snapshot) || !isComparable(detail)) {
          topComparePhase = 'invalid'; topCompareNote = '所选对比快照与当前快照的类目/数据源/接口/排名口径不一致或不完整'; render(); return
        }
        topCompare = detail; topComparePhase = 'ready'; render(); return
      }
      const priorDate = previousBusinessDay(snapshot.businessDate)
      const held = []
      let offset = 0
      for (;;) {
        const page = await request.get('/api/operations/top100/snapshots', {
          ...current, date: priorDate, categoryConfigId: null, providerId: snapshot.providerId, limit: 50, offset,
        }, topController?.signal)
        if (!still()) return
        const rows = page.snapshots || []
        held.push(...rows)
        if (!page.hasMore || !rows.length) break
        offset += rows.length
        if (offset > 1000) break
      }
      for (const candidate of baselineCandidates(held, snapshot, priorDate)) {
        const raw = await request.get(topSnapshotPath(candidate.snapshotId), {}, topController?.signal)
        if (!still()) return
        const detail = raw?.snapshot || null
        if (!detail || detail.snapshotId !== candidate.snapshotId || !isComparable(detail)) continue
        topCompare = detail; topComparePhase = 'ready'; render(); return
      }
      topComparePhase = 'missing'
      topCompareNote = `前一业务日 ${priorDate} 没有同身份（类目/数据源/接口/排名口径）的完整快照`
    } catch (caught) {
      if (caught.name === 'AbortError' || !still()) return
      topComparePhase = 'error'; topCompareNote = caught.message
    }
    render()
  }
  /** Bounded visible-run polling of the Top100 setting; a run that ends re-reads the snapshot list once. */
  function pollTop100() {
    if (!topConfig?.openRun) { if (topPoll !== null) clearTimeout(topPoll); topPoll = null; return }
    if (topPoll !== null) return
    topPoll = setTimeout(async () => {
      topPoll = null
      if (!active) return
      const current = scopeRef()
      if (!current || !topConfig?.openRun) return
      if (!pageVisible()) { pollTop100(); return }
      const previousRun = topConfig.openRun.runId
      try {
        const raw = await request.get(topConfigPath(current), {}, undefined)
        if (!active) return
        topConfig = raw?.config || topConfig
        if (previousRun !== (topConfig.openRun?.runId || '')) { render(); if (!topConfig.openRun) await loadTop100() }
        else pollTop100()
      } catch { pollTop100() }
    }, 15000)
  }
  const topMovements = () => (topComparePhase === 'ready' && topSnapshot && topCompare ? movementIndex(topSnapshot.products, topCompare.products) : new Map())
  const topCompareNoteText = () => (topComparePhase === 'loading'
    ? '正在读取前一业务日的同身份完整快照…'
    : topComparePhase === 'ready' ? null : topCompareNote || null)
  function topMovers(body) {
    const currentDate = topSnapshot?.businessDate || ''
    const priorDate = topCompare?.businessDate || previousBusinessDay(currentDate)
    const panel = $('div', 'na-panel')
    panel.append($('h3', 'na-panel-title', '排名变化 Top10'), $('p', 'hint', `${priorDate || UNKNOWN} → ${currentDate || UNKNOWN} · 仅比较同身份（类目/数据源/接口/排名口径）的完整快照；未知排名不进入榜单`))
    const note = topCompareNoteText()
    if (note) panel.append(noticeEl(note, topComparePhase === 'error' ? 'error' : 'warn'))
    if (topComparePhase === 'ready' && topCompare) {
      const { rises, falls } = rankMovers(topSnapshot.products, topCompare.products)
      for (const [title, items, tone] of [['上升', rises, 'na-up'], ['下降', falls, 'na-down']]) {
        const section = $('div', 'na-movers')
        section.append($('h4', '', `${title}（${items.length}）`))
        if (!items.length) section.append($('p', 'hint', '没有可对比的变化'))
        for (const mover of items) {
          const row = $('div', 'na-mover')
          if (mover.imageUrl) row.append(Object.assign($('img', 'na-thumb'), { src: mover.imageUrl, alt: mover.asin, loading: 'lazy' }))
          else row.append($('span', 'na-missing', DASH))
          row.append($('strong', 'na-mover-asin', mover.asin), $('span', 'na-sub', mover.brand || DASH))
          const entry = moverEntry(mover)
          if (entry) row.append($('span', `chip ${entry === 'new' ? 'warn' : 'muted'}`, entry === 'new' ? '新增' : '跌出'))
          row.append($('span', 'na-mover-ranks', `${moverRankText(mover.prior, 'prior')} → ${moverRankText(mover.current, 'current')}`), $('strong', tone, moverDeltaText(mover)))
          section.append(row)
        }
        panel.append(section)
      }
    }
    body.append(panel)
  }
  function top100Panel(root) {
    const { root: box, body } = card('Top100 类目榜单', '单一类目配置 + 已发布日快照；排名、价格、销量均来自快照')
    const configStatus = $('div', 'na-ribbon')
    if (topConfig) {
      const confirmation = topConfig.categoryConfirmation?.state || 'unconfirmed'
      configStatus.append(chip(`${topConfig.label} · ${top100Provider(topConfig.providerId)}`), chip(`类目节点 ${topConfig.categoryNodeId}`, 'muted'), chip(topConfig.enabled ? '启用' : '已暂停', topConfig.enabled ? 'muted' : 'warn'), chip(`类目确认 ${confirmation}`, confirmation === 'confirmed' ? 'muted' : 'warn'), chip(`最近运行 ${topConfig.lastRun ? RUN_STATE[topConfig.lastRun.state] || topConfig.lastRun.state : '无'}`, 'muted'))
    }
    if (topConfig?.openRun) configStatus.append(chip(`运行中 ${topConfig.openRun.progress || ''}`, 'warn'))
    configStatus.append(btn(topConfig ? '编辑类目' : '配置类目', () => topSetup()), btn('刷新', () => refreshDispatch('Top100', '/api/operations/top100/refresh', { ...scopeRef() }, () => loadTop100()), 'btn'))
    if (topConfig?.openRun) configStatus.append(btn('停止运行', () => write('停止 Top100 运行', 'POST', `/api/operations/top100/runs/${encodeURIComponent(topConfig.openRun.runId)}/stop`, {}, () => loadTop100())))
    body.append(configStatus)
    const filterRow = $('div', 'na-toolbar')
    const mode = selectEl({ options: [{ value: 'today', label: '今日（业务日）' }, { value: 'date', label: '指定日' }, { value: 'range', label: '区间' }], value: topFilters.mode, onChange: () => { topFilters.mode = mode.value; topOffset = 0; topSelectedId = ''; loadTop100() } })
    const date = textInput({ type: 'date', value: topFilters.date, onInput: value => { topFilters.date = value } })
    const from = textInput({ type: 'date', value: topFilters.from, onInput: value => { topFilters.from = value } })
    const to = textInput({ type: 'date', value: topFilters.to, onInput: value => { topFilters.to = value } })
    const provider = selectEl({ options: [{ value: '', label: '全部数据源' }, { value: 'sellersprite', label: 'SellerSprite' }, { value: 'sorftime-legacy', label: 'Sorftime' }], value: topProvider, onChange: () => { topProvider = provider.value; topOffset = 0; topSelectedId = ''; loadTop100() } })
    filterRow.append(field('范围', mode), field('日期', date), field('起', from), field('止', to), field('数据源', provider), btn('应用', () => { topOffset = 0; topSelectedId = ''; loadTop100() }))
    body.append(filterRow)
    if (topError) body.append(noticeEl(topError, 'error'), btn('重试 Top100', loadTop100))
    if (!topConfig) { body.append(noticeEl('尚未配置 Top100 类目；不会展示演示数据', 'warn')); root.append(box.root); return }
    if (topConfig.dataLayer === 'unavailable') body.append(noticeEl('数据层不可用；快照读取可能失败', 'error'))
    if (topConfig.dispatchBlock) body.append(noticeEl(`刷新被阻止：${topConfig.dispatchBlock.blockCode}${topConfig.dispatchBlock.unavailableReason ? ` · ${topConfig.dispatchBlock.unavailableReason}` : ''}`, 'warn'))
    if (topSnapshotList) {
      const snaps = (topSnapshotList.snapshots || []).map(snapshotMeta)
      const head = [['业务日', '类目（节点）', '数据源 · 接口 · 口径', '采集时间', '产品数', '完整性', '快照', '对比基准']]
      const rows = snaps.map(meta => [
        meta.businessDate,
        `${meta.label || DASH}（${meta.nodeId || DASH}）`,
        `${top100Provider(meta.providerId)} · ${meta.interfaceId || DASH} · ${meta.rankKind || DASH}`,
        meta.collectedAt || DASH,
        `${meta.productCount}/${meta.expectedCount || UNKNOWN}`,
        meta.completeness || UNKNOWN,
        btn(meta.snapshotId === topSelectedId ? '已选' : '查看', () => loadTop100Snapshot(meta.snapshotId).then(render)),
        btn(meta.snapshotId === topCompareId ? '对比中' : '设为对比', () => { topCompareId = topCompareId === meta.snapshotId ? '' : meta.snapshotId; if (topSnapshot) resolveTopCompare(topSnapshot, topRevision) }),
      ])
      body.append(tableEl({ head, rows, cls: 'metrics-table', caption: '快照列表' }))
      body.append($('div', 'na-toolbar').append(
        btn(topCompareId ? '改回自动对比（前一日）' : '自动对比：前一业务日', () => { topCompareId = ''; if (topSnapshot) resolveTopCompare(topSnapshot, topRevision) }, 'btn'),
        btn(topSnapshotList.hasMore ? '更多快照' : '已到末尾', () => { if (topSnapshotList.hasMore) { topOffset += 20; loadTop100() } }, 'btn'),
      ))
    }
    if (topSnapshot) {
      const meta = snapshotMeta(topSnapshot)
      body.append($('h3', 'na-panel-title', `${meta.businessDate} · ${meta.label || DASH}（${meta.path || meta.nodeId || '路径未知'}）`))
      body.append($('div', 'scope').append(
        chip(`配置 ${meta.configId || DASH}`), chip(`节点 ${meta.nodeId || DASH}`, 'muted'), chip(`${top100Provider(meta.providerId)} · ${meta.interfaceId || DASH}`, 'muted'),
        chip(`排名口径 ${meta.rankKind || DASH}`, 'muted'), chip(`发布 ${meta.publishedAt || meta.collectedAt || UNKNOWN}`, 'muted'),
        chip(`币种 ${topSnapshot.currency || UNKNOWN}`, 'muted'), chip(`返回 ${(topSnapshot.products || []).length}/${topSnapshot.productCount ?? UNKNOWN}`, 'muted'),
      ))
      topMovers(body)
      body.append($('h3', 'na-panel-title', '产品表'))
      const movements = topMovements()
      const note = topCompareNoteText()
      const head = [['排名', '变化', '大类排名', '图片', 'ASIN', '品牌', '价格', '评分', '评论', '月销量', '30天销量', '上架日', '在架天数', '配送', 'A+', '视频']]
      const rows = sortByRank(topSnapshot.products || []).map(product => {
        const cell = movementCell(movements.get(product.asin), note, Boolean(product.asin))
        const asin = product.asinUrl ? Object.assign($('a', 'text-link', product.asin || UNKNOWN), { href: product.asinUrl }) : (product.asin || UNKNOWN)
        const rank = product.minorCategoryRank === null || product.minorCategoryRank === undefined ? product.rank : product.minorCategoryRank
        return [
          rank === null || rank === undefined ? DASH : count(rank), { text: cell.text, cls: cell.kind === 'up' ? 'na-up' : cell.kind === 'down' ? 'na-down' : '', title: cell.label },
          product.majorCategoryRank === null ? DASH : count(product.majorCategoryRank),
          product.imageUrl ? Object.assign($('img', 'na-thumb'), { src: product.imageUrl, alt: product.asin || '', loading: 'lazy' }) : DASH, asin, product.brand || DASH,
          product.price === null ? DASH : `${num(product.price)} ${product.currency || ''}`, product.rating === null ? DASH : num(product.rating), product.reviewCount === null ? DASH : count(product.reviewCount),
          product.parentMonthlySales === null ? DASH : count(product.parentMonthlySales), product.childSales30d === null ? DASH : count(product.childSales30d), product.listedAt || UNKNOWN,
          product.listingDays === null ? DASH : count(product.listingDays), product.fulfillment || DASH, product.hasAPlus === null ? UNKNOWN : product.hasAPlus ? '是' : '否', product.hasVideo === null ? UNKNOWN : product.hasVideo ? '是' : '否',
        ]
      })
      body.append(tableEl({ head, rows, cls: 'metrics-table na-top100', caption: 'Top100 产品表' }))
      body.append($('p', 'hint', '未知排名显示为破折号；变化基于同一 ASIN 的小类排名对比，未提供排名的行不参与排名变化。'))
    }
    root.append(box.root)
  }
  function topSetup() {
    const current = scopeRef()
    if (!current) return
    const dialog = openDialog({ title: 'Top100 类目配置', cls: 'na-dialog', onClose: () => { dialogs = dialogs.filter(item => item !== dialog) } })
    dialogs.push(dialog)
    const label = textInput({ value: topConfig?.label || project()?.name || '' , maxLength: 64 })
    const provider = selectEl({ options: [{ value: 'sellersprite', label: 'SellerSprite（优先）' }, { value: 'sorftime-legacy', label: 'Sorftime（旧适配）' }], value: topConfig?.providerId === 'sorftime-legacy' ? 'sorftime-legacy' : 'sellersprite' })
    const node = textInput({ value: topConfig?.categoryNodeId || '', maxLength: 64, placeholder: '类目节点 ID（必填）' })
    const path = textInput({ value: topConfig?.categoryPath || '', maxLength: 512, placeholder: '类目路径（可选）' })
    const enabled = checkInput({ checked: topConfig?.enabled ?? true, label: '启用每日采集' })
    dialog.body.append($('p', 'hint', '名称默认跟随项目；节点 ID 由数据源定义。保存后重新读取配置。'), field('名称', label), field('数据源', provider), field('类目节点', node), field('类目路径', path), enabled)
    dialog.foot.append(btn('保存', () => { if (!node.value.trim()) return; write('保存 Top100 配置', 'PUT', `/api/operations/top100/config/${encodeURIComponent(current.projectId)}/${encodeURIComponent(current.siteCode)}`, { label: label.value.trim(), providerId: provider.value, categoryNodeId: node.value.trim(), categoryPath: path.value.trim() || null, enabled: enabled.input.checked }, async () => { dialog.close(); await loadTop100() }) }))
    if (topConfig) dialog.foot.append(btn('删除配置', () => write('删除 Top100 配置', 'DELETE', `/api/operations/top100/config/${encodeURIComponent(current.projectId)}/${encodeURIComponent(current.siteCode)}`, undefined, async () => { dialog.close(); await loadTop100() })))
  }

  // ---------------------------------------------------------------- keyword monitoring
  const keywordConfigPath = current => `/api/operations/keyword-monitoring/config/${encodeURIComponent(current.projectId)}/${encodeURIComponent(current.siteCode)}`
  const keywordPairKey = (asin, keyword) => `${String(asin).trim().toUpperCase()}\u0000${String(keyword).trim().toUpperCase()}`
  const pairsFromConfig = config => new Set((config?.enabledPairs || []).map(pair => keywordPairKey(pair.asin, pair.keyword)))
  const selectedPairList = (config, selected) => (config?.asins || []).flatMap(asin =>
    (config?.keywords || []).filter(keyword => selected.has(keywordPairKey(asin, keyword))).map(keyword => ({ asin, keyword })))
  const lineState = (keys, selected) => {
    if (!keys.length) return 'none'
    const on = keys.filter(key => selected.has(key)).length
    return on === 0 ? 'none' : on === keys.length ? 'all' : 'some'
  }
  const rowKeys = (asin, keywords) => keywords.map(keyword => keywordPairKey(asin, keyword))
  const columnKeys = (keyword, asins) => asins.map(asin => keywordPairKey(asin, keyword))
  const allKeys = (asins, keywords) => asins.flatMap(asin => rowKeys(asin, keywords))
  const applyPairs = (keys, on) => {
    const next = new Set(keywordPairs || [])
    for (const key of keys) { if (on) next.add(key); else next.delete(key) }
    keywordPairs = next
    render()
  }
  async function loadKeyword() {
    const current = scopeRef()
    if (!current) return
    keywordController?.abort(); keywordRevision += 1
    const id = keywordRevision
    keywordController = new AbortController()
    keywordError = ''
    render()
    try {
      const raw = await request.get(keywordConfigPath(current), {}, keywordController.signal)
      if (id !== keywordRevision || !active) return
      if (!raw?.config) throw new Error('响应缺少监控配置')
      if (raw.config.projectId !== current.projectId || raw.config.siteCode !== current.siteCode) throw new Error('监控配置范围与请求不一致')
      keywordState = { config: raw.config, businessDate: raw.businessDate || null, lastRun: raw.lastRun || null, collectionPolicy: raw.collectionPolicy || null }
      keywordPairs = pairsFromConfig(raw.config)
      if (!keywordQuery.keyword || !raw.config.keywords.includes(keywordQuery.keyword)) keywordQuery.keyword = raw.config.keywords[0] || ''
      if (keywordQuery.keyword) await loadKeywordMatrix(id)
    } catch (caught) {
      if (id !== keywordRevision || caught.name === 'AbortError') return
      keywordError = caught.message
    }
    render()
  }
  async function loadKeywordMatrix(revision = keywordRevision) {
    const current = scopeRef()
    if (!current || !keywordQuery.keyword) return
    try {
      const query = { ...current, keyword: keywordQuery.keyword, position: keywordQuery.position }
      if (keywordQuery.mode === 'custom' && isIsoDate(keywordQuery.start) && isIsoDate(keywordQuery.end)) { query.startDate = keywordQuery.start; query.endDate = keywordQuery.end }
      const raw = await request.get('/api/operations/keyword-monitoring/ranks', query, keywordController?.signal)
      if (revision !== keywordRevision) return
      if (raw.projectId !== current.projectId || raw.siteCode !== current.siteCode || raw.keyword !== keywordQuery.keyword || raw.position !== keywordQuery.position) throw new Error('排名响应与请求不一致')
      keywordMatrix = raw
    } catch (caught) { if (caught.name !== 'AbortError') keywordError = caught.message }
  }
  const pairOn = (asin, keyword) => !!keywordPairs?.has(keywordPairKey(asin, keyword))
  function keywordPanel(root) {
    const { root: box, body } = card('关键词排名监控', 'ASIN × 关键词组合；缺失排名是缺口，不是 0')
    if (!keywordState) { body.append(noticeEl(keywordError ? `读取失败：${keywordError}` : '正在读取关键词监控…', keywordError ? 'error' : 'warn')); root.append(box.root); return }
    const config = keywordState.config
    const bar = $('div', 'na-toolbar')
    const keyword = selectEl({ options: config.keywords.map(value => ({ value, label: value })), value: keywordQuery.keyword, onChange: () => { keywordQuery.keyword = keyword.value; loadKeywordMatrix().then(render) } })
    const position = selectEl({ options: [{ value: 'or', label: '自然排名' }, { value: 'sbv', label: '视频位' }], value: keywordQuery.position, onChange: () => { keywordQuery.position = position.value; loadKeywordMatrix().then(render) } })
    const mode = selectEl({ options: [{ value: 'auto', label: '自动回看' }, { value: 'custom', label: '自定义' }], value: keywordQuery.mode, onChange: () => { keywordQuery.mode = mode.value; render() } })
    const start = textInput({ type: 'date', value: keywordQuery.start, onInput: value => { keywordQuery.start = value } })
    const end = textInput({ type: 'date', value: keywordQuery.end, onInput: value => { keywordQuery.end = value } })
    bar.append(field('关键词', keyword), field('位置', position), field('区间', mode), field('起', start), field('止', end), btn('读取', () => loadKeywordMatrix().then(render)), btn('设置', () => keywordSettings()), btn('立即采集', () => refreshDispatch('关键词监控', '/api/operations/keyword-monitoring/refresh', { ...scopeRef(), collectionPolicy: 'naturalGapXiyouV1' }, () => loadKeyword()), 'btn'), btn('导出 PNG', () => keywordExport(), 'btn'))
    body.append(bar, $('p', 'hint', `配置：${config.asins.length} 个 ASIN × ${config.keywords.length} 个关键词，已选 ${selectedPairList(config, keywordPairs || new Set()).length} 个组合；采集状态 ${config.enabled ? '启用' : '停用'}；业务日 ${keywordState.businessDate || UNKNOWN}；最近运行 ${keywordState.lastRun ? `${keywordState.lastRun.state}${keywordState.lastRun.errorCode ? ` · ${keywordState.lastRun.errorCode}` : ''}` : '无'}`))
    if (keywordMatrix) {
      const matrix = keywordMatrix
      body.append($('p', 'hint', `矩阵 ${matrix.keyword} · ${matrix.position === 'or' ? '自然排名' : '视频位'} · ${matrix.asins.length} 个 ASIN · ${matrix.dates.length} 天${matrix.range ? `（服务端范围 ${matrix.range.from || '?'}~${matrix.range.to || '?'}）` : ''}`))
      const head = [['ASIN', ...matrix.dates.map(date => date.slice(5))]]
      const rows = matrix.asins.map(asin => {
        const cells = [{ node: (() => { const node = $('span', 'na-product'); const image = matrix.productImages?.find(item => item.asin === asin)?.imageUrl; if (image) node.append(Object.assign($('img', 'na-thumb'), { src: image, alt: asin })); node.append($('strong', '', asin)); return node })() }]
        for (const date of matrix.dates) {
          const point = matrix.rows.find(row => row.asin === asin && row.date === date)
          const failure = matrix.naturalFailures?.find(item => item.asin === asin && item.date === date)
          if (!point) cells.push({ text: failure ? `缺（${failure.reason}）` : DASH, cls: 'na-num na-missing', title: failure ? `请求 ${failure.requestId}` : '无观测记录（不是 0）' })
          else cells.push({ text: `${point.totalRank === null ? DASH : count(point.totalRank)}${point.page !== null ? ` · P${point.page}/${point.pageRank === null ? DASH : point.pageRank}` : ''}`, cls: 'na-num', title: `采集 ${point.collectedAt} · 来源 ${point.providerId}` })
        }
        return cells
      })
      body.append(tableEl({ head, rows, cls: 'metrics-table na-kmatrix', caption: '关键词排名矩阵' }))
    }
    const pairs = $('div', 'na-pair-panel')
    const selected = keywordPairs || new Set()
    const all = allKeys(config.asins, config.keywords), allState = lineState(all, selected)
    pairs.append($('p', 'hint', `采集组合草稿：已选 ${selectedPairList(config, selected).length} / ${config.asins.length * config.keywords.length}；勾选只改草稿，点“保存组合”才写入。`))
    const bulk = $('div', 'na-toolbar')
    bulk.append(
      btn(allState === 'all' ? '清空全部组合' : '全选全部组合', () => applyPairs(all, allState !== 'all'), 'btn'),
      btn(keywordSaveBusy ? '保存中…' : '保存组合', () => saveKeywordPairs(), 'btn'),
    )
    pairs.append(bulk)
    const pairHead = [[{ text: 'ASIN / 关键词' }, ...config.keywords.map(word => ({ node: btn(`${word}${lineState(columnKeys(word, config.asins), selected) === 'all' ? ' ✓' : ''}`, () => applyPairs(columnKeys(word, config.asins), lineState(columnKeys(word, config.asins), selected) !== 'all'), 'na-sort') }))]]
    const pairRows = config.asins.map(asin => {
      const rowState = lineState(rowKeys(asin, config.keywords), selected)
      return [{ node: btn(`${asin}${rowState === 'all' ? ' ✓' : rowState === 'some' ? ' ±' : ''}`, () => applyPairs(rowKeys(asin, config.keywords), rowState !== 'all'), 'na-sort') },
        ...config.keywords.map(word => ({ node: checkInput({ checked: selected.has(keywordPairKey(asin, word)), label: '', onChange: value => applyPairs([keywordPairKey(asin, word)], value) }) }))]
    })
    pairs.append(tableEl({ head: pairHead, rows: pairRows, cls: 'metrics-table na-pair-table', caption: '采集组合' }))
    body.append(pairs)
    if (keywordError) body.append(noticeEl(keywordError, 'error'))
    root.append(box.root)
  }
  /** Draft combinations are written as the whole configuration after the explicit confirmation gate. */
  function saveKeywordPairs() {
    const current = scopeRef()
    if (!current || !keywordState) return
    const config = keywordState.config
    keywordSaveBusy = true; render()
    write('保存采集组合', 'PUT', keywordConfigPath(current), {
      asins: config.asins, keywords: config.keywords, enabled: config.enabled,
      enabledPairs: selectedPairList(config, keywordPairs || new Set()), providerId: config.providerId,
    }, async () => { await loadKeyword() })
    keywordSaveBusy = false
  }
  function keywordSettings() {
    const current = scopeRef()
    if (!current || !keywordState) return
    const dialog = openDialog({ title: '关键词监控设置', cls: 'na-dialog', onClose: () => { dialogs = dialogs.filter(item => item !== dialog) } })
    dialogs.push(dialog)
    const config = keywordState.config
    const asins = $('textarea', 'na-textarea'); asins.rows = 5; asins.value = config.asins.join('\\n')
    const keywords = $('textarea', 'na-textarea'); keywords.rows = 5; keywords.value = config.keywords.join('\\n')
    const enabled = checkInput({ checked: config.enabled, label: '启用每日采集' })
    const provider = selectEl({ options: [{ value: 'sorftime-legacy', label: 'Sorftime（旧）' }, { value: 'xydc', label: 'XYDC' }], value: config.providerId || 'sorftime-legacy' })
    const list = $('div', 'na-pairs')
    const selected = new Set(config.enabledPairs.map(pair => `${pair.asin}|${pair.keyword}`))
    const rebuild = () => {
      list.replaceChildren()
      for (const asin of lines(asins.value)) for (const word of lines(keywords.value)) {
        const checked = selected.has(`${asin}|${word}`)
        list.append(checkInput({ checked, label: `${asin} · ${word}`, onChange: value => { const key = `${asin}|${word}`; if (value) selected.add(key); else selected.delete(key) } }))
      }
    }
    rebuild()
    for (const area of [asins, keywords]) area.addEventListener('change', () => {
      for (const key of [...selected]) { const [asin, word] = key.split('|'); if (!lines(asins.value).includes(asin) || !lines(keywords.value).includes(word)) selected.delete(key) }
      rebuild()
    })
    const bulk = $('div', 'na-toolbar')
    bulk.append(
      btn('全选组合', () => { for (const asin of lines(asins.value)) for (const word of lines(keywords.value)) selected.add(`${asin}|${word}`); rebuild() }, 'btn'),
      btn('清空组合', () => { selected.clear(); rebuild() }, 'btn'),
    )
    dialog.body.append($('p', 'hint', 'ASIN 每行一个；组合勾选决定采集范围。保存为整体配置写入。'), field('ASIN', asins), field('关键词', keywords), field('数据源', provider), enabled, bulk, $('h3', 'na-panel-title', '采集组合'), list)
    dialog.foot.append(btn('保存配置', () => write('保存关键词监控配置', 'PUT', keywordConfigPath(current), { asins: lines(asins.value), keywords: lines(keywords.value), enabled: enabled.input.checked, enabledPairs: [...selected].map(key => { const [asin, word] = key.split('|'); return { asin, keyword: word } }), providerId: provider.value }, async () => { dialog.close(); await loadKeyword() })))
    dialog.foot.append(btn('清空配置', () => write('清空关键词监控配置', 'DELETE', keywordConfigPath(current), undefined, async () => { dialog.close(); await loadKeyword() })))
  }
  async function keywordExport() {
    const current = scopeRef()
    if (!current || !keywordState) return
    const exportUrls = new Set()
    const dialog = openDialog({ title: '导出排名 PNG（分组多页）', cls: 'na-dialog', onClose: () => {
      keywordExportController?.abort()
      for (const url of exportUrls) URL.revokeObjectURL(url)
      exportUrls.clear()
      dialogs = dialogs.filter(item => item !== dialog)
    } })
    dialogs.push(dialog)
    const options = { ...keywordExportOptions }
    const preset = selectEl({ options: EXPORT_DATE_PRESETS.map(([value, label]) => ({ value, label })), value: options.preset, onChange: () => { options.preset = preset.value; keywordExportOptions.preset = preset.value } })
    const scopeSelect = selectEl({ options: [{ value: 'all', label: '全部配置关键词' }, { value: 'current', label: '仅当前关键词' }], value: options.allKeywords ? 'all' : 'current', onChange: () => { options.allKeywords = scopeSelect.value === 'all'; keywordExportOptions.allKeywords = options.allKeywords } })
    const pairsOnly = checkInput({ checked: options.enabledPairsOnly, label: '仅导出已启用的 ASIN × 关键词组合', onChange: value => { options.enabledPairsOnly = value; keywordExportOptions.enabledPairsOnly = value } })
    const allSites = checkInput({ checked: options.allSites, label: `导出本项目全部站点（${projectSites(project()).join(' / ') || '未配置'}）`, onChange: value => { options.allSites = value; keywordExportOptions.allSites = value } })
    const status = $('p', 'hint', 'PNG 在浏览器内按关键词分组、多页生成；不下载服务端文件，不触发采集。缺观测显示破折号，不补 0。')
    const preview = $('div', 'na-export-preview')
    dialog.body.append(field('日期范围', preset), field('关键词范围', scopeSelect), pairsOnly.node || pairsOnly, allSites.node || allSites, status, preview)
    let cancelled = false
    dialog.foot.append(btn('取消', () => { cancelled = true; keywordExportController?.abort(); dialog.close() }), btn('生成', async () => {
      keywordExportController?.abort(); keywordExportController = new AbortController()
      const signal = keywordExportController.signal
      preview.replaceChildren()
      status.textContent = '正在读取配置与排名…'
      const sites = options.allSites && projectSites(project()).length ? projectSites(project()) : [current.siteCode]
      try {
        const sheets = []
        for (const site of sites) {
          if (cancelled) return
          const siteScope = { projectId: current.projectId, siteCode: site }
          const state = site === current.siteCode ? keywordState : await request.get(keywordConfigPath(siteScope), {}, signal)
          const config = state?.config
          if (!config || config.projectId !== current.projectId || config.siteCode !== site) throw new Error(`${site}：监控配置缺失或范围不一致`)
          const words = options.allKeywords ? [...config.keywords] : [keywordQuery.keyword].filter(Boolean)
          if (!words.length || !config.asins.length) throw new Error(`${site}：没有可导出的关键词或 ASIN`)
          const sourceRange = site === current.siteCode && keywordMatrix?.range ? { from: keywordMatrix.range.from, to: keywordMatrix.range.to } : { from: '', to: '' }
          const range = options.preset === 'current' && isIsoDate(sourceRange.from) && isIsoDate(sourceRange.to)
            ? exportRange('current', sourceRange)
            : exportRange(options.preset === 'current' ? '30d' : options.preset, { businessDate: state.businessDate })
          const matrices = []
          for (const word of words) {
            const parts = []
            for (const part of exportQueryRanges(range.from, range.to)) {
              if (cancelled) return
              const raw = await request.get('/api/operations/keyword-monitoring/ranks', {
                projectId: current.projectId, siteCode: site, keyword: word, position: keywordQuery.position,
                startDate: part.from, endDate: part.to, providerId: config.providerId,
              }, signal)
              if (raw.projectId !== current.projectId || raw.siteCode !== site || raw.keyword !== word || raw.position !== keywordQuery.position ||
                  raw.range?.from !== part.from || raw.range?.to !== part.to) throw new Error(`${word}：排名响应与请求范围不一致，已停止导出`)
              if (config.asins.some(asin => !(raw.asins || []).includes(asin))) throw new Error(`${word}：排名响应的 ASIN 与配置不一致，已停止导出`)
              parts.push(raw)
            }
            matrices.push(mergeKeywordParts(parts, range))
          }
          sheets.push(buildExportSheet({
            projectId: current.projectId, siteCode: site, projectName: project()?.name || current.projectId,
            position: keywordQuery.position, providerId: config.providerId, keywords: words, asins: config.asins,
            from: range.from, to: range.to, businessDate: state.businessDate, matrices,
            pairs: options.enabledPairsOnly ? config.enabledPairs : null,
          }))
        }
        for (const sheet of sheets) {
          if (cancelled) return
          status.textContent = `正在绘制 ${sheet.siteCode}…`
          const images = await renderPages(sheet, {
            title: `${sheet.projectName || current.projectId} · ${sheet.siteCode} · ${sheet.position === 'or' ? '自然排名' : '视频位'}`,
            subtitle: `${sheet.groups.length} 个关键词 · ${sheet.groups.reduce((total, group) => total + group.rows.length, 0)} 行 · ${sheet.from} ~ ${sheet.to}`,
            page: (index, total) => `第 ${index}/${total} 页`,
            signal,
            onProgress: (done, total) => { status.textContent = `正在绘制 ${sheet.siteCode}：${done}/${total} 页` },
          })
          images.forEach((image, index) => {
            const name = exportFileName(sheet, index, images.length)
            const url = URL.createObjectURL(image.blob)
            exportUrls.add(url)
            const figure = $('figure', 'na-export-page')
            figure.append(Object.assign($('img', 'na-export-img'), { src: url, alt: name }), Object.assign($('a', 'text-link', '下载 PNG'), { href: url, download: name }))
            figure.append($('figcaption', '', `${sheet.siteCode} · ${name} · ${image.width} × ${image.height}`))
            preview.append(figure)
          })
        }
        status.textContent = `生成完成：${preview.children.length} 张 PNG（按关键词分组、超长自动分页）。`
      } catch (caught) {
        if (!cancelled) status.textContent = `导出失败：${caught.message}（未执行采集）`
      }
    }, 'btn primary'))
  }
  function mergeKeywordParts(parts, range) {
    const first = parts[0]
    const images = new Map()
    for (const part of parts) for (const image of part.productImages || []) if (image.imageUrl) images.set(image.asin, image.imageUrl)
    return {
      ...first,
      range: { from: range.from, to: range.to, maxDays: first.range?.maxDays ?? 30 },
      dates: [...new Set(parts.flatMap(part => part.dates || []))].sort(),
      rows: parts.flatMap(part => part.rows || []),
      naturalFailures: parts.flatMap(part => part.naturalFailures || []),
      productImages: [...images].map(([asin, imageUrl]) => ({ asin, imageUrl })),
    }
  }

  // ---------------------------------------------------------------- competitor monitoring
  async function loadCompetitor() {
    const current = scopeRef()
    if (!current) return
    competitorController?.abort(); competitorRevision += 1
    const id = competitorRevision
    competitorController = new AbortController()
    competitorError = ''
    render()
    try {
      const raw = await request.get(`/api/operations/competitor-monitoring/config/${encodeURIComponent(current.projectId)}/${encodeURIComponent(current.siteCode)}`, {}, competitorController.signal)
      if (id !== competitorRevision || !active) return
      competitorState = raw.competitorConfig
      competitorDate = competitorDate || competitorState.businessDate
      await loadCompetitorProducts(id)
    } catch (caught) {
      if (id !== competitorRevision || caught.name === 'AbortError') return
      competitorError = caught.message
    }
    render()
  }
  async function loadCompetitorProducts(revision = competitorRevision) {
    const current = scopeRef()
    if (!current || !isIsoDate(competitorDate)) return
    try {
      competitorProducts = await request.get('/api/operations/competitor-monitoring/products', { ...current, date: competitorDate }, competitorController?.signal)
      if (revision !== competitorRevision) return
      competitorPrevious = null
      try { competitorPrevious = await request.get('/api/operations/competitor-monitoring/products', { ...current, date: addDays(competitorDate, -1) }, competitorController.signal) } catch { competitorPrevious = null }
    } catch (caught) { if (caught.name !== 'AbortError') competitorError = caught.message }
  }
  function competitorPanel(root) {
    const { root: box, body } = card('竞品监控', '每日快照；停用或无数据的目标不展示价格/排名')
    if (!competitorState) { body.append(noticeEl(competitorError ? `读取失败：${competitorError}` : '正在读取竞品监控…', competitorError ? 'error' : 'warn')); root.append(box.root); return }
    const bar = $('div', 'na-toolbar')
    const date = textInput({ type: 'date', value: competitorDate, max: competitorState.businessDate, onInput: value => { competitorDate = value } })
    bar.append(field('日期', date), btn('读取', () => loadCompetitorProducts().then(render)), btn('设置关注', () => competitorSettings()), btn('立即采集', () => refreshDispatch('竞品监控', '/api/operations/competitor-monitoring/refresh', { ...scopeRef() }, () => loadCompetitor()), 'btn'), btn('今天', () => { competitorDate = competitorState.businessDate; loadCompetitorProducts().then(render) }))
    body.append(bar, $('p', 'hint', `计划 ${competitorState.schedule}（${competitorState.timeZone}）· 关注 ${competitorState.config.items.length} 个，启用 ${competitorState.config.items.filter(item => item.enabled).length} · 最近运行 ${competitorState.lastRun ? competitorState.lastRun.state : '无'}`))
    if (competitorError) body.append(noticeEl(competitorError, 'error'))
    const previous = new Map((competitorPrevious?.items || []).map(item => [item.asin, item]))
    if (competitorProducts) {
      if (competitorProducts.date !== competitorDate) body.append(noticeEl(`响应日期 ${competitorProducts.date} 与请求 ${competitorDate} 不一致；不展示`, 'error'))
      else {
        const head = [['ASIN', '商品', '状态', '价格', '优惠', '子类目排名', '数据日', '来源', '与昨日']]
        const rows = competitorProducts.items.map(item => {
          const before = previous.get(item.asin)
          const deltas = []
          if (before && before.status === 'available' && item.status === 'available') {
            if (before.price !== null && item.price !== null && before.price !== item.price) deltas.push(`价 ${count(before.price)}→${count(item.price)}`)
            if ((before.coupon || '') !== (item.coupon || '')) deltas.push('优惠变化')
            for (const rank of item.subcategoryRanks) { const old = before.subcategoryRanks.find(entry => entry.name === rank.name); if (old && old.rank !== null && rank.rank !== null && old.rank !== rank.rank) deltas.push(`${rank.name} #${old.rank}→#${rank.rank}`) }
          }
          const product = $('span', 'na-product')
          if (item.imageUrl) product.append(Object.assign($('img', 'na-thumb'), { src: item.imageUrl, alt: item.asin }))
          product.append($('strong', '', item.title || item.asin), $('span', 'na-sub', item.asin))
          return [item.asin, product, statusText(item.status), item.price === null ? DASH : `${num(item.price)} ${item.currency || ''}`, item.coupon === null ? DASH : item.coupon === '' ? '无优惠' : item.coupon, item.subcategoryRanks.map(rank => `${rank.name}: ${rank.rank === null ? DASH : count(rank.rank)}`).join('；') || DASH, item.dataDate || DASH, `${item.providerId || DASH}${item.sourceUpdatedAt ? ` · ${item.sourceUpdatedAt}` : ''}`, deltas.join('；') || DASH]
        })
        body.append(tableEl({ head, rows, cls: 'metrics-table na-competitor', caption: '竞品快照' }))
      }
    }
    root.append(box.root)
  }
  function competitorSettings() {
    const current = scopeRef()
    if (!current || !competitorState) return
    const dialog = openDialog({ title: '竞品关注设置', cls: 'na-dialog', onClose: () => { dialogs = dialogs.filter(item => item !== dialog) } })
    dialogs.push(dialog)
    const draft = new Map(competitorState.config.items.map(item => [item.asin, item.enabled]))
    const add = textInput({ placeholder: '输入 10 位 ASIN，逗号分隔' })
    const list = $('div', 'na-watch')
    let invalid = []
    const rebuild = () => {
      list.replaceChildren()
      for (const [asin, enabled] of draft) {
        const row = $('span', 'na-chip')
        row.append($('span', '', asin), checkInput({ checked: enabled, label: '启用', onChange: value => draft.set(asin, value) }), btn('删除', () => { draft.delete(asin); rebuild() }, 'na-sort'))
        list.append(row)
      }
      if (invalid.length) list.append(noticeEl(`无效/重复 ASIN：${invalid.join('、')}`, 'warn'))
    }
    rebuild()
    const addButton = btn('添加', () => {
      invalid = []
      for (const asin of lines(add.value)) {
        if (!/^[A-Z0-9]{10}$/.test(asin) || draft.has(asin)) invalid.push(asin)
        else draft.set(asin, true)
      }
      add.value = ''; rebuild()
    })
    dialog.body.append($('p', 'hint', '提交的列表就是完整关注列表；移除只停止后续采集，历史保留。'), field('新增 ASIN', add), addButton, list)
    dialog.foot.append(btn('保存列表', () => write('保存竞品关注', 'PUT', `/api/operations/competitor-monitoring/config/${encodeURIComponent(current.projectId)}/${encodeURIComponent(current.siteCode)}`, { items: [...draft].map(([asin, enabled]) => ({ asin, enabled })) }, async () => { dialog.close(); await loadCompetitor() })))
  }

  // ---------------------------------------------------------------- project management
  function projectDialog(mode) {
    if (!options) return
    const dialog = openDialog({ title: mode === 'create' ? '新建项目' : '项目设置', cls: 'na-dialog', onClose: () => { dialogs = dialogs.filter(item => item !== dialog) } })
    dialogs.push(dialog)
    const target = mode === 'edit' ? project() : null
    const name = textInput({ value: target?.name || '', maxLength: 64 })
    const sites = (options.sites || []).map(site => ({ site, node: checkInput({ checked: (target?.sites || []).some(entry => entry.siteCode === site.siteCode), label: site.label }) }))
    dialog.body.append(field('名称', name), $('p', 'hint', '站点可多选；保存后按服务端结果重新读取。'), ...sites.map(entry => entry.node))
    dialog.foot.append(btn('保存', async () => {
      const chosen = sites.filter(entry => entry.node.input.checked).map(entry => entry.site.siteCode)
      if (!name.value.trim() || !chosen.length) { notices.push('项目名称与至少一个站点必填'); return }
      if (mode === 'create') await write('新建项目', 'POST', '/api/operations/projects', { name: name.value.trim(), sites: chosen }, async () => { dialog.close(); await loadOptions() })
      else await write('保存项目', 'PATCH', `/api/operations/projects/${encodeURIComponent(target.projectId)}`, { name: name.value.trim(), sites: chosen }, async () => { dialog.close(); await loadOptions() })
    }))
    if (mode === 'edit') dialog.foot.append(btn('删除项目', () => write('删除项目', 'DELETE', `/api/operations/projects/${encodeURIComponent(target.projectId)}`, undefined, async () => { dialog.close(); projectId = ''; siteCode = ''; await loadOptions() })))
  }

  function render() {
    if (!active) return
    const root = $('div', 'next-analytics na-operations')
    main.replaceChildren(root)
    const { root: bar, body } = card('项目与站点', '项目 + 站点是唯一隔离单位；切换范围会丢弃上一个范围的读取与抽屉')
    const projectTabs = $('div', 'seg')
    for (const item of options?.projects || []) projectTabs.append(Object.assign(btn(item.name, () => selectProject(item.projectId)), { 'data-project': item.projectId }))
    if (options) projectTabs.append(btn('新建项目', () => projectDialog('create'), 'btn'))
    body.append(projectTabs)
    const sites = projectSites(project())
    const siteTabs = $('div', 'seg')
    for (const code of sites) siteTabs.append(Object.assign(btn(code, () => selectSite(code)), { 'data-site': code }))
    const current = project()
    body.append(siteTabs, current ? btn('编辑项目', () => projectDialog('edit'), 'btn') : null)
    root.append(bar)
    if (optionError) { root.append(noticeEl(`选项读取失败：${optionError}`, 'error'), btn('重试选项', loadOptions)); return }
    if (!options) { root.append(noticeEl('正在读取运营选项…', 'warn')); return }
    if (!options.projects.length) { root.append(noticeEl('还没有项目；创建项目后才能配置模块', 'warn')); return }
    const tabs = $('div', 'seg')
    for (const [key, label] of MODULES) {
      const info = (options.modules || []).find(item => item.moduleKey === key)
      tabs.append(Object.assign(btn(`${label}${info && info.state !== 'implemented' ? '（未启用）' : ''}`, () => selectModule(key), info && info.state !== 'implemented' ? 'na-disabled' : ''), { 'data-module': key }))
    }
    root.append(tabs)
    for (const notice of [...new Set(notices)].slice(-6)) root.append(noticeEl(notice, 'warn'))
    const info = moduleInfo()
    if (!info || (info.state !== 'implemented' && moduleKey !== 'ownedAsin')) { root.append(noticeEl(`${info?.label || moduleKey}：服务端标记 ${info?.state || '未提供'}${info?.unavailableReason ? ` · ${info.unavailableReason}` : ''}`, 'warn')); return }
    if (moduleKey === 'marketTraffic') marketPanel(root)
    else if (moduleKey === 'top100') top100Panel(root)
    else if (moduleKey === 'keywordMonitoring') keywordPanel(root)
    else if (moduleKey === 'competitorMonitoring') competitorPanel(root)
    else root.append(noticeEl(`${info.label}：服务端当前未启用该模块${info.unavailableReason ? ` · ${info.unavailableReason}` : ''}`, 'warn'))
  }

  return {
    enter() {
      active = true
      const url = decodeOps(typeof location === 'undefined' ? '' : location.search)
      projectId = url.projectId; siteCode = url.siteCode; moduleKey = url.moduleKey; weeks = url.weeks; notices = []
      scope = null; traffic = null; topConfig = null; topSnapshotList = null; topSnapshot = null; topSelectedId = ''; topCompareId = ''; topCompare = null; topComparePhase = 'idle'; topCompareNote = ''
      keywordState = null; keywordMatrix = null; keywordPairs = null; competitorState = null; competitorProducts = null
      if (options) startScope(); else loadOptions()
      render()
    },
    stop() {
      active = false
      stopPolling()
      if (topPoll !== null) clearTimeout(topPoll); topPoll = null
      keywordExportController?.abort(); keywordExportController = null
      optionController?.abort(); scopeController?.abort(); trafficController?.abort(); topController?.abort(); keywordController?.abort(); competitorController?.abort()
      scopeRevision += 1; trafficRevision += 1; topRevision += 1; keywordRevision += 1; competitorRevision += 1
      for (const dialog of dialogs) dialog.close()
      dialogs = []
    },
  }
}
