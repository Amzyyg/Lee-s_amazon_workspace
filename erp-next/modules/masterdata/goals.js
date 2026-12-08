// 业绩目标 (nav id `goals`): dashboard / targets / settings / history in CNY, with server-owned aggregates
// (/api/performance-goals/*). Money stays a decimal string; nothing here recomputes a completion rate or a team sum.
import {
  el, card, chip, notice, button, textInput, textArea, selectBox, checkbox, field, tableNode, dialog, confirmBox,
  createScope, scoped, urlState, empty, ensureStyles,
} from './core.js'
import {
  ALL_MONTHS, QUARTERS, monthsOfQuarter, monthKey, nextMonthOf, parseYearMonth, periodBounds, validateRange,
  parseTargetInput, wanInputText, formatWan, formatPercent, formatMoment, addDecimals, subtractDecimals,
  isNegativeDecimal, barWidth, shortId,
} from './format.js'

const BASE = '/api/performance-goals'
const TABS = [['dashboard', '目标看板'], ['plan', '目标录入'], ['settings', '人员与年度名单'], ['audit', '变更历史']]
const PERSON_STATES = { active: '在职', inactive: '停用' }
const ERRORS = {
  staleRevision: () => '数据版本已过期，本次未写入；请重新读取后再提交。',
  monthHasTargets: months => `以下月份仍有目标金额：${months}；请先清空目标或使用目标转移。`,
  personInactive: () => '该人员已停用，不能参与新的目标或名单调整。',
  personNotInYear: () => '该人员不在所选年度名单中。',
  monthTransferred: () => '该月份的目标已转移，不能直接编辑。',
  sourceIdentityOverlap: () => '该来源账号与负责人的认领区间与其他记录重叠。',
  identityAlreadyEnded: () => '该来源身份已结束，不能再次结束。',
  sourceNotParticipating: months => `调出来源在这些月份不参与：${months}。`,
  destinationNotParticipating: months => `调入人员在在这些月份不参与：${months}。`,
  destinationHasTargets: months => `调入人员在这些月份已有目标：${months}。`,
  transferNoTargets: () => '所选区间没有任何目标金额可转移。',
  samePerson: () => '调出与调入不能是同一人。',
  transferSpansYears: () => '目标转移不能跨年度。',
  transferNotFuture: () => '只能转移尚未开始的未来月份。',
  reversedTransfer: () => '转移区间顺序不正确。',
  invalidAmount: () => '目标金额必须是非负、最多两位小数的 CNY 金额。',
  monthNotParticipating: months => `以下月份不在参与范围内：${months}。`,
  duplicateMonth: () => '同一次保存中不能重复提交同一个月。',
  invalidReason: () => '必须填写原因（1–500 字）。',
  invalidEndMonth: () => '结束月份不合法或早于起始月份。',
  personNotFound: () => '人员不存在，请刷新。',
  identityNotFound: () => '来源身份不存在，请刷新。',
  invalidYear: () => '年度超出允许范围。',
  emptyPeople: () => '至少需要一个人员条目。',
  tooManyPeople: () => '一次提交的人员过多。',
  invalidPerson: () => '人员 ID 不能为空。',
  invalidMonths: months => `参与月份必须在 1–12：${months}。`,
  duplicateMonths: () => '参与月份不能重复。',
  invalidDisplayName: () => '显示名称不合法。',
  invalidState: () => '人员状态不合法。',
  emptyUpdate: () => '没有需要保存的变更。',
  invalidSourceAccount: () => '来源账号不能为空或过长。',
  invalidOwnerName: () => '历史负责人不能为空或过长。',
  invalidFromMonth: () => '起始月份必须是 yyyy-MM。',
  invalidToMonth: () => '结束月份必须是 yyyy-MM 且不早于起始月份。',
  reversedMonthRange: () => '结束月份早于起始月份。',
  invalidIdentity: () => '来源身份文本不合法。',
  invalidLimit: () => '分页大小不合法。',
  invalidOffset: () => '分页偏移不合法。',
  invalidAction: () => '审计动作筛选不合法。',
  unknownPerson: () => '未知人员。',
  invalidQuarter: () => '季度不合法。',
  invalidMonth: () => '月份不合法。',
  invalidRange: () => '自定义区间不合法。',
  incompleteRange: () => '自定义区间需要同时填写起止日期。',
  reversedRange: () => '自定义区间的起始日期晚于结束日期。',
  rangeOutsidePeriod: () => '自定义区间必须在所选周期内。',
  rangeTooLong: () => '自定义区间超过允许天数。',
}

const goalFailure = error => {
  if (error === null || error === undefined) return null
  if (error.kind === 'aborted') return null
  if (error.kind === 'unavailable') return { kind: 'unavailable', stale: false, title: '目标模块暂不可用', detail: error.detail ?? '服务或数据表未就绪，请稍后重试。', months: [], currentRevision: null }
  if (error.kind === 'timeout') return { kind: 'timeout', stale: false, title: '请求超时，结果未知', detail: '不会自动重试；请先读取核对。', months: [], currentRevision: null }
  if (error.kind === 'network') return { kind: 'network', stale: false, title: '网络请求失败', detail: error.message ?? '', months: [], currentRevision: null }
  const context = error.context ?? {}
  const months = Array.isArray(context.months) ? context.months : []
  const monthText = months.map(month => `${month} 月`).join('、')
  const code = error.code ?? null
  const stale = code === 'staleRevision'
  const known = code !== null && Object.prototype.hasOwnProperty.call(ERRORS, code)
  const title = known ? ERRORS[code](monthText) : `请求失败${error.status ? `（HTTP ${error.status}）` : ''}`
  const revision = typeof context.currentRevision === 'number' ? context.currentRevision : null
  return { kind: 'http', stale, code, title, detail: error.detail ?? (stale && revision !== null ? `当前版本 r${revision}` : null), months, currentRevision: revision, personId: context.personId ?? null }
}

const completionView = completion => {
  if (completion?.state === 'ok' && completion.rate !== null) {
    const over = !isNegativeDecimal(completion.rate) && barWidth(completion.rate) > 100
    return { kind: 'rate', percent: formatPercent(completion.rate), bar: barWidth(completion.rate), negative: isNegativeDecimal(completion.rate), over, actual: completion.actual, target: completion.target }
  }
  const kind = completion?.state === 'ok' ? 'actualUnknown' : completion?.state ?? 'notComparable'
  return { kind, percent: null, bar: 0, negative: false, over: false, actual: completion?.actual ?? null, target: completion?.target ?? null }
}
const COMPLETION_LABEL = { targetUnset: '目标未填', zeroTarget: '目标为 0', actualUnknown: '实际未知', notStarted: '尚未开始', notComparable: '区间不可比' }

const completionBar = (completion, label) => {
  const view = completionView(completion)
  const wrap = el('div', 'md-completion')
  wrap.append(el('span', 'md-completion__label', label))
  if (view.kind === 'rate') {
    const track = el('span', 'md-bar')
    const fill = el('span', `md-bar__fill${view.negative ? ' md-bar__fill--neg' : view.over ? ' md-bar__fill--over' : ''}`)
    fill.style.width = `${view.bar}%`
    track.append(fill)
    wrap.append(track, el('strong', view.negative ? 'md-neg' : '', view.percent))
    if (view.actual !== null || view.target !== null) wrap.append(el('span', 'md-hint', `${formatWan(view.actual)} / ${formatWan(view.target)}`))
  } else {
    wrap.append(el('span', 'md-hint', COMPLETION_LABEL[view.kind] ?? view.kind))
  }
  return wrap
}

const teamTargetText = (value, state, comparable) => {
  if (value !== null) return formatWan(value)
  if (!comparable) return '区间不可比'
  return state === 'empty' ? '无参与人员' : state === 'incomplete' ? '部分人员未填' : '未填写'
}

const monthSeries = (dashboard, field) => {
  const months = dashboard.scope.comparable ? dashboard.scope.goalMonths : []
  return months.map(month => {
    const who = dashboard.people.filter(person => (person.participatingMonths ?? []).includes(month))
    const targets = who.map(person => {
      const cell = (person.goal.months ?? []).find(item => item.month === month)
      return cell ? (field === 'sales' ? cell.salesTarget : cell.profitTarget) : null
    })
    const targetKnown = who.length > 0 && targets.every(value => value !== null)
    const actuals = who.map(person => (person.actual.months ?? []).find(item => item.month === month))
    const complete = who.length > 0 && actuals.every(item => item !== undefined && item.state === 'complete')
    return { month, target: targetKnown ? addDecimals(targets) : null, targetKnown, actual: complete ? addDecimals(actuals.map(item => (field === 'sales' ? item.sales : item.netProfit) ?? '0')) : null, actualState: complete ? 'known' : actuals.some(item => item !== undefined) ? 'unknown' : 'none' }
  })
}

export function createGoalsPage(main, client) {
  ensureStyles(import.meta.url)
  const url = urlState('pg.')
  let host = null, scope = null
  let options = null, optionsError = null, year = null, tab = 'dashboard', version = 0
  let dash = { mode: 'quarter', quarter: 1, month: 1, personIds: [], from: '', to: '', metric: 'sales', validation: '' }
  let dashData = null, dashError = null, dashLoading = false, dashToken = 0
  let planData = null, planError = null, planLoading = false, planToken = 0
  let planQuarter = 1, planPerson = '', drafts = new Map(), reason = '', saving = false, saveError = null, planStale = false, planNotice = '', planSaved = ''
  let rosterData = null, rosterError = null, rosterLoading = false, rosterDrafts = new Map(), rosterReason = '', rosterSaving = false, rosterError2 = null, rosterNotice = ''
  let auditData = null, auditError = null, auditLoading = false, auditToken = 0
  let audit = { scopeYear: true, personId: '', action: '', limit: 25, offset: 0, expanded: new Set() }
  let dialogs = []
  let peopleNotice = '', peopleError = null, creating = false, newName = '', newReason = ''
  let transferOpen = false

  const openDialog = box => { dialogs.push(box); return box }
  const closeDialogs = () => { for (const box of dialogs) box.destroy(); dialogs = [] }
  const yearLimits = () => options?.limits ?? { yearFrom: 2000, yearTo: 2100, maxReasonLength: 500, maxAuditPageSize: 100, maxDisplayNameLength: 80, maxIdentityTextLength: 200, maxRangeDays: 366, maxPeoplePerWrite: 100 }
  const yearChoices = () => {
    if (options === null) return []
    const set = new Set([options.currentYear - 1, options.currentYear, options.currentYear + 1, ...(options.years ?? []).map(item => item.year)])
    if (year !== null) set.add(year)
    return [...set].filter(item => item >= yearLimits().yearFrom && item <= yearLimits().yearTo).sort((a, b) => b - a)
  }
  const yearSummary = () => (options?.years ?? []).find(item => item.year === year) ?? null
  const personName = personId => (options?.people ?? []).find(person => person.personId === personId)?.displayName ?? shortId(personId)
  const anyDirty = () => drafts.size > 0 || rosterDrafts.size > 0
  let unloadBound = false
  const beforeUnload = event => { event.preventDefault(); event.returnValue = '' }
  const syncUnloadGuard = () => {
    const needed = anyDirty() && scope !== null
    if (needed && !unloadBound && typeof window !== 'undefined') { window.addEventListener('beforeunload', beforeUnload); unloadBound = true }
    else if (!needed && unloadBound) { window.removeEventListener('beforeunload', beforeUnload); unloadBound = false }
  }

  const persist = () => url.write({
    year: year ?? '', tab: tab === 'dashboard' ? '' : tab,
    mode: dash.mode === 'quarter' ? '' : dash.mode, q: dash.mode === 'quarter' && dash.quarter === defaultQuarter() ? '' : dash.quarter,
    m: dash.mode === 'month' ? dash.month : '', people: dash.personIds.join(','), from: dash.from, to: dash.to,
    metric: dash.metric === 'sales' ? '' : dash.metric, pq: planQuarter, pp: planPerson,
    ay: audit.scopeYear ? '' : '0', ap: audit.personId, aa: audit.action, al: audit.limit === 25 ? '' : audit.limit, ao: audit.offset === 0 ? '' : audit.offset,
  })

  function defaultQuarter() { return options !== null && year === options.currentYear ? options.currentQuarter : 1 }
  function defaultMonth() { return options !== null && year === options.currentYear ? options.currentMonth : 1 }

  async function loadOptions() {
    try {
      const result = await scoped(scope, signal => client.readJson(`${BASE}/options`, null, signal))
      if (result.skipped) return
      options = result.value
      optionsError = null
      if (year === null) year = options.currentYear
      if (dash.quarter === 1 && year === options.currentYear) dash.quarter = options.currentQuarter
    } catch (caught) {
      options = null
      optionsError = caught
    }
    render()
  }

  async function loadDashboard() {
    if (year === null) return
    const token = ++dashToken
    dashLoading = true
    dashError = null
    render()
    const payload = { year, quarter: dash.mode === 'quarter' ? dash.quarter : null, month: dash.mode === 'month' ? dash.month : null, personIds: dash.personIds, from: dash.from, to: dash.to }
    try {
      const result = await scoped(scope, signal => client.readJson(`${BASE}/dashboard`, payload, signal))
      if (result.skipped || token !== dashToken) return
      if ((result.value?.scope?.year ?? null) !== year) return
      dashData = result.value
      dashError = null
    } catch (caught) {
      if (token !== dashToken) return
      dashData = null
      dashError = caught
    } finally {
      if (token === dashToken) { dashLoading = false; render() }
    }
  }

  function applyDashboard() {
    if (year === null) return
    const bounds = periodBounds(year, dash.mode === 'quarter' ? dash.quarter : null, dash.mode === 'month' ? dash.month : null)
    const issue = validateRange(dash.from, dash.to, bounds, yearLimits().maxRangeDays)
    if (issue !== null) {
      dash.validation = { incomplete: '自定义区间需要同时填写起止日期。', reversed: '起始日期不能晚于结束日期。', outside: '区间必须落在所选周期内。', tooLong: '区间超过允许天数。', invalid: '日期格式不合法。' }[issue] ?? '区间不合法。'
      render()
      return
    }
    dash.validation = ''
    persist()
    void loadDashboard()
  }
  async function loadPlan() {
    if (year === null) return
    const target = year
    const token = ++planToken
    planLoading = true
    planError = null
    render()
    try {
      const result = await scoped(scope, signal => client.readJson(`${BASE}/plan/${target}`, null, signal))
      if (result.skipped || token !== planToken) return
      if (result.value?.year !== target || target !== year) return
      planData = result.value
      planError = null
      planStale = false
      if (drafts.size > 0) rebaseDrafts()
    } catch (caught) {
      if (token !== planToken) return
      planData = null
      planError = caught
    } finally {
      if (token === planToken) { planLoading = false; render() }
    }
  }

  async function loadRoster() {
    if (year === null) return
    const target = year
    rosterLoading = true
    rosterError = null
    try {
      const result = await scoped(scope, signal => client.readJson(`${BASE}/roster/${target}`, null, signal))
      if (result.skipped || result.value?.year !== target || target !== year) return
      rosterData = result.value
      rosterError = null
    } catch (caught) {
      rosterData = null
      rosterError = caught
    } finally {
      if (target === year) { rosterLoading = false; render() }
    }
  }

  async function loadAudit() {
    const token = ++auditToken
    auditLoading = true
    auditError = null
    render()
    try {
      const result = await scoped(scope, signal => client.readJson(`${BASE}/audit`, { year: audit.scopeYear ? year : null, personId: audit.personId, action: audit.action, limit: audit.limit, offset: audit.offset }, signal))
      if (result.skipped || token !== auditToken) return
      auditData = result.value
      auditError = null
    } catch (caught) {
      if (token !== auditToken) return
      auditData = null
      auditError = caught
    } finally {
      if (token === auditToken) { auditLoading = false; render() }
    }
  }

  // ---------------------------------------------------------------- plan drafts
  const planCell = (personId, month) => {
    const person = (planData?.people ?? []).find(item => item.personId === personId)
    if (!person || (person.transferredMonths ?? []).some(cell => cell.month === month)) return null
    return (person.months ?? []).find(cell => cell.month === month) ?? null
  }
  const cellValue = (cell, field) => (cell === null ? undefined : field === 'sales' ? cell.salesTarget : cell.profitTarget)
  const draftKey = (personId, month, field) => `${personId}|${month}|${field}`

  function editDraft(personId, month, field, text, keepEqual = false) {
    const key = draftKey(personId, month, field)
    const server = cellValue(planCell(personId, month), field)
    if (server === undefined) return
    const existing = drafts.get(key)
    const parsed = parseTargetInput(text)
    if (!keepEqual && parsed.ok && parsed.value === server && !existing?.conflict) { drafts.delete(key); render(); return }
    drafts.set(key, { text, base: existing?.base ?? server, conflict: existing?.conflict ?? false })
    render()
  }

  function rebaseDrafts() {
    let conflicts = 0, dropped = 0
    for (const [key, draft] of [...drafts]) {
      const [personId, monthText, field] = key.split('|')
      const server = cellValue(planCell(personId, Number(monthText)), field)
      if (server === undefined) { drafts.delete(key); dropped += 1; continue }
      if (server !== draft.base) {
        const parsed = parseTargetInput(draft.text)
        if (parsed.ok && parsed.value === server) { drafts.delete(key); dropped += 1; continue }
        drafts.set(key, { ...draft, conflict: true })
        conflicts += 1
      } else drafts.set(key, { ...draft, base: server })
    }
    if (conflicts + dropped > 0) planNotice = `重新读取后：${conflicts} 处与服务端冲突，${dropped} 处已同步。`
  }

  function resolveConflict(key, keepMine) {
    const [personId, monthText, field] = key.split('|')
    const server = cellValue(planCell(personId, Number(monthText)), field)
    if (server === undefined) { drafts.delete(key); render(); return }
    if (keepMine) drafts.set(key, { ...drafts.get(key), base: server, conflict: false })
    else drafts.delete(key)
    render()
  }

  function draftIssues() { return [...drafts.entries()].filter(([, draft]) => !parseTargetInput(draft.text).ok) }
  const conflictKeys = () => [...drafts.entries()].filter(([, draft]) => draft.conflict).map(([key]) => key)

  function buildTargetsBody() {
    const trimmed = reason.trim()
    if (trimmed.length < 1 || trimmed.length > yearLimits().maxReasonLength) return { ok: false, error: 'reason' }
    if (draftIssues().length > 0) return { ok: false, error: 'invalid' }
    if (conflictKeys().length > 0) return { ok: false, error: 'conflict' }
    const months = monthsOfQuarter(planQuarter)
    const people = []
    let cells = 0
    for (const person of planData?.people ?? []) {
      const rows = []
      for (const month of months) {
        const sales = drafts.get(draftKey(person.personId, month, 'sales'))
        const profit = drafts.get(draftKey(person.personId, month, 'profit'))
        if (!sales && !profit) continue
        const cell = planCell(person.personId, month)
        if (cell === null) continue
        const pick = (draft, server) => {
          if (!draft) return server
          const parsed = parseTargetInput(draft.text)
          return parsed.ok ? parsed.value : server
        }
        rows.push({ month, salesTarget: pick(sales, cell.salesTarget), profitTarget: pick(profit, cell.profitTarget) })
      }
      if (rows.length > 0) { people.push({ personId: person.personId, revision: person.revision, months: rows }); cells += rows.length }
    }
    if (people.length === 0) return { ok: false, error: 'empty' }
    return { ok: true, body: { reason: trimmed, people }, cells }
  }

  async function savePlan() {
    if (planData === null || saving) return
    const built = buildTargetsBody()
    if (!built.ok) {
      saveError = { title: { reason: '必须填写原因。', invalid: '存在非法金额，请先修正。', conflict: '存在与服务端冲突的单元格，请先选择保留哪一侧。', empty: '当前季度没有可保存的修改。' }[built.error], detail: null, stale: false }
      render()
      return
    }
    saving = true
    saveError = null
    render()
    try {
      await client.write('PUT', `${BASE}/plan/${year}`, { body: built.body, timeoutMs: 90_000 })
      for (const key of [...drafts.keys()]) { const [, monthText] = key.split('|'); if (monthsOfQuarter(planQuarter).includes(Number(monthText))) drafts.delete(key) }
      reason = ''
      planSaved = `已保存 ${built.cells} 个单元格，正在重新读取服务端合计…`
      planStale = true
      version += 1
      await Promise.all([loadPlan(), loadOptions(), loadRoster()])
    } catch (caught) {
      saveError = goalFailure(caught)
      if (saveError?.stale) planStale = true
    } finally {
      saving = false
      render()
    }
  }

  // ---------------------------------------------------------------- roster drafts
  const rosterBase = personId => (rosterData?.directory ?? []).find(person => person.personId === personId)?.participatingMonths ?? []
  const sameMonths = (a, b) => a.length === b.length && a.every((month, index) => month === b[index])
  const sorted = months => [...new Set(months)].sort((a, b) => a - b)
  function setRoster(personId, months) {
    const clean = sorted(months)
    if (sameMonths(clean, sorted(rosterBase(personId)))) rosterDrafts.delete(personId)
    else rosterDrafts.set(personId, clean)
    render()
  }
  const effectiveMonths = personId => rosterDrafts.get(personId) ?? rosterBase(personId)
  const blockedRoster = () => {
    const blocked = new Map()
    if (planData === null) return blocked
    for (const [personId, months] of rosterDrafts) {
      const removed = rosterBase(personId).filter(month => !months.includes(month))
      const withAmounts = removed.filter(month => { const cell = planCell(personId, month); return cell !== null && (cell.salesTarget !== null || cell.profitTarget !== null) })
      if (withAmounts.length > 0) blocked.set(personId, withAmounts)
    }
    return blocked
  }

  async function saveRoster() {
    if (rosterData === null || rosterSaving) return
    const trimmed = rosterReason.trim()
    const maxReason = rosterData.limits?.maxReasonLength ?? yearLimits().maxReasonLength
    if (trimmed.length < 1 || trimmed.length > maxReason) { rosterError2 = { title: '必须填写原因（1–' + maxReason + ' 字）。', detail: null }; render(); return }
    if (rosterDrafts.size === 0) { rosterError2 = { title: '没有需要保存的名单调整。', detail: null }; render(); return }
    if (blockedRoster().size > 0) { rosterError2 = { title: '有月份仍含目标金额，不能从年度名单移除。', detail: null }; render(); return }
    const people = []
    for (const [personId, months] of rosterDrafts) {
      const row = (rosterData.people ?? []).find(person => person.personId === personId)
      if (!row && months.length === 0) { rosterError2 = { title: '新增成员至少需要一个月。', detail: null }; render(); return }
      people.push({ personId, months: [...months], revision: row ? row.revision : null })
    }
    rosterSaving = true
    rosterError2 = null
    render()
    try {
      await client.write('PUT', `${BASE}/roster/${year}`, { body: { reason: trimmed, people }, timeoutMs: 90_000 })
      rosterDrafts = new Map()
      rosterReason = ''
      rosterNotice = `${year} 年度名单已保存`
      version += 1
      await Promise.all([loadRoster(), loadPlan(), loadOptions()])
    } catch (caught) {
      rosterError2 = goalFailure(caught)
      if (rosterError2?.stale) await loadRoster()
    } finally {
      rosterSaving = false
      render()
    }
  }

  // ---------------------------------------------------------------- people writes
  async function createPerson() {
    if (creating) return
    const name = newName.trim()
    if (name.length < 1 || name.length > yearLimits().maxDisplayNameLength) { peopleError = { title: '名称长度必须在 1–' + yearLimits().maxDisplayNameLength + ' 字之间。', detail: null }; render(); return }
    if (newReason.trim().length < 1) { peopleError = { title: '必须填写原因。', detail: null }; render(); return }
    const taken = (options?.people ?? []).some(person => person.displayName === name)
    if (taken) { peopleError = { title: '同名人员已存在；人员以 personId 区分，重名需在名称中标注区分。', detail: null }; render(); return }
    creating = true
    peopleError = null
    render()
    try {
      await client.write('POST', `${BASE}/persons`, { body: { displayName: name, reason: newReason.trim() } })
      peopleNotice = `已新增人员 ${name}`
      newName = ''
      newReason = ''
      version += 1
      await Promise.all([loadOptions(), loadRoster()])
    } catch (caught) { peopleError = goalFailure(caught) }
    finally { creating = false; render() }
  }

  function openPersonDialog(person, kind, identity) {
    const box = openDialog(dialog({ title: `${kind === 'rename' ? '编辑人员' : kind === 'identity' ? '新增来源身份' : '结束来源身份'} · ${person.displayName}`, width: '720px' }))
    let displayName = person.displayName, state = person.state, sourceAccount = '', ownerName = '', fromMonth = '', toMonth = '', lastMonth = '', personReason = '', manual = kind === 'identity'
    const now = (options?.businessDate ?? '').slice(0, 7)
    fromMonth = now
    lastMonth = identity ? (now >= identity.fromMonth ? now : identity.fromMonth) : now
    const form = el('div', 'md-form')
    const errorBox = el('div')
    const draw = () => {
      form.replaceChildren()
      if (kind === 'rename') {
        form.append(field('显示名称', textInput({ value: displayName, maxLength: yearLimits().maxDisplayNameLength, label: '显示名称', onInput: e => { displayName = e.target.value } })))
        form.append(field('状态', selectBox({ options: Object.entries(PERSON_STATES).map(([value, label]) => ({ value, label })), value: state, label: '状态', onChange: value => { state = value } })))
        form.append(el('p', 'md-hint', '改名不改变历史目标的归属；人员以稳定 personId 识别。'))
      } else if (kind === 'identity') {
        form.append(el('p', 'md-hint', '销售实际值只按（来源账号 + 历史负责人 + 含首尾的月份窗口）精确归属，不按姓名合并。'))
        form.append(field('来源账号（原样保存）', textInput({ value: sourceAccount, maxLength: yearLimits().maxIdentityTextLength, label: '来源账号', onInput: e => { sourceAccount = e.target.value } })))
        form.append(field('历史负责人（原样保存）', textInput({ value: ownerName, maxLength: yearLimits().maxIdentityTextLength, label: '历史负责人', onInput: e => { ownerName = e.target.value } })))
        form.append(field('起始月份', textInput({ value: fromMonth, type: 'month', label: '起始月份', onChange: e => { fromMonth = e.target.value } })))
        form.append(field('结束月份（留空=仍然有效）', textInput({ value: toMonth, type: 'month', label: '结束月份', onChange: e => { toMonth = e.target.value } })))
        const observed = options?.observed
        if (observed?.state === 'available' && (observed.rows ?? []).length > 0) {
          const optionsList = observed.rows.slice(0, 200).map(row => ({ value: JSON.stringify([row.sourceAccount, row.ownerName]), label: `${row.ownerName} · ${row.sourceAccount}${(row.claimedBy ?? []).length > 0 ? '（已被认领）' : ''}` }))
          form.append(field('从观测身份选择（可选，原样复制）', selectBox({ options: [{ value: '', label: '手动输入' }, ...optionsList], value: '', label: '观测身份', onChange: value => { if (!value) return; const [account, owner] = JSON.parse(value); sourceAccount = account; ownerName = owner; manual = true; draw() } })))
        }
        if (observed?.state === 'unavailable') form.append(notice(`观测身份不可用：${observed.unavailableReason ?? '原因未提供'}`, 'warn'))
        if (observed?.truncated) form.append(notice('观测身份列表已截断，仅显示部分候选。', 'warn'))
      } else if (identity) {
        form.append(el('p', '', `来源账号 ${identity.sourceAccount} · 负责人 ${identity.ownerName} · 窗口 ${identity.fromMonth} → ${identity.toMonth ?? '仍然有效'}`))
        form.append(field('最后认领月份', textInput({ value: lastMonth, type: 'month', min: identity.fromMonth, label: '最后认领月份', onChange: e => { lastMonth = e.target.value } })))
        form.append(el('p', 'md-hint', '结束身份不会删除历史归属，只是不再认领之后月份。'))
      }
      form.append(field('原因（写入审计）', textArea({ value: personReason, maxLength: yearLimits().maxReasonLength, label: '原因', onInput: e => { personReason = e.target.value } })))
      form.append(button('提交', () => void submit(), { tone: 'primary' }))
      form.append(errorBox)
    }
    async function submit() {
      errorBox.replaceChildren()
      if (personReason.trim().length < 1) { errorBox.append(notice('必须填写原因。', 'error')); return }
      try {
        if (kind === 'rename') {
          if (displayName.trim() === person.displayName && state === person.state) { errorBox.append(notice('没有需要保存的变更。', 'error')); return }
          await client.write('PATCH', `${BASE}/persons/${encodeURIComponent(person.personId)}`, { body: { displayName: displayName.trim(), state, revision: person.revision, reason: personReason.trim() } })
          peopleNotice = '人员已更新'
        } else if (kind === 'identity') {
          if (parseYearMonth(fromMonth) === null || (toMonth !== '' && (parseYearMonth(toMonth) === null || toMonth < fromMonth))) { errorBox.append(notice('月份格式必须为 yyyy-MM，且结束不早于起始。', 'error')); return }
          await client.write('POST', `${BASE}/persons/${encodeURIComponent(person.personId)}/source-identities`, { body: { sourceAccount, ownerName, fromMonth, toMonth: toMonth === '' ? null : toMonth, revision: person.revision, reason: personReason.trim() } })
          peopleNotice = '来源身份已新增'
        } else if (identity) {
          if (parseYearMonth(lastMonth) === null || lastMonth < identity.fromMonth) { errorBox.append(notice('最后认领月份不合法。', 'error')); return }
          await client.write('POST', `${BASE}/persons/${encodeURIComponent(person.personId)}/source-identities/${encodeURIComponent(identity.mappingId)}/end`, { body: { lastClaimedMonth: lastMonth, revision: person.revision, reason: personReason.trim() } })
          peopleNotice = '来源身份已结束'
        }
        personReason = ''
        box.close()
        version += 1
        await Promise.all([loadOptions(), loadRoster(), loadPlan()])
      } catch (caught) {
        const view = goalFailure(caught)
        if (view) errorBox.append(notice(view.title, 'error'))
        if (view?.stale) await loadOptions()
      }
    }
    draw()
    box.body.append(form)
    box.footer.append(button('取消', () => box.close()))
    box.show()
  }
  // ---------------------------------------------------------------- transfer dialog
  function openTransfer() {
    if (planData === null) return
    const box = openDialog(dialog({ title: `目标转移 · ${planData.year}`, width: '760px' }))
    let fromPersonId = '', toPersonId = '', fromMonth = 0, throughMonth = 0, transferReason = '', busy = false, error = null, versions = null
    const next = nextMonthOf(planData.businessDate)
    const futureMonths = ALL_MONTHS.filter(month => planData.year * 12 + month >= next.year * 12 + next.month)
    const eligible = (planData.people ?? []).filter(person => (person.participatingMonths ?? []).length > 0)
    const source = () => (planData.people ?? []).find(person => person.personId === fromPersonId) ?? null
    const target = () => (planData.people ?? []).find(person => person.personId === toPersonId) ?? null
    const hasAmounts = cell => cell !== null && cell !== undefined && (cell.salesTarget !== null || cell.profitTarget !== null)
    const issues = () => {
      if (!fromPersonId || !toPersonId) return [{ code: 'missingPerson', months: [] }]
      if (fromPersonId === toPersonId) return [{ code: 'samePerson', months: [] }]
      if (fromMonth < 1 || throughMonth < 1) return [{ code: 'reversed', months: [] }]
      if (throughMonth < fromMonth) return [{ code: 'reversed', months: [] }]
      const months = ALL_MONTHS.filter(month => month >= fromMonth && month <= throughMonth)
      const out = []
      const sourceMonths = source()?.participatingMonths ?? []
      const targetMonths = target()?.participatingMonths ?? []
      const missingSource = months.filter(month => !sourceMonths.includes(month))
      if (missingSource.length > 0) out.push({ code: 'sourceNotParticipating', months: missingSource })
      const missingTarget = months.filter(month => !targetMonths.includes(month))
      if (missingTarget.length > 0) out.push({ code: 'destinationNotParticipating', months: missingTarget })
      const filled = months.filter(month => hasAmounts(planCell(toPersonId, month)))
      if (filled.length > 0) out.push({ code: 'destinationHasTargets', months: filled })
      if (out.length === 0 && !months.some(month => hasAmounts(planCell(fromPersonId, month)))) out.push({ code: 'transferNoTargets', months })
      return out
    }
    const ISSUE_TEXT = {
      missingPerson: '请选择调出与调入人员。', samePerson: '调出与调入不能是同一人。', reversed: '月份顺序不正确。',
      sourceNotParticipating: months => `调出人员在这些月份不参与：${months}。`, destinationNotParticipating: months => `调入人员在这些月份不参与：${months}。`,
      destinationHasTargets: months => `调入人员在这些月份已有目标：${months}。`, transferNoTargets: '所选区间没有可转移的目标金额。',
    }
    const issueText = issue => { const text = ISSUE_TEXT[issue.code]; const months = issue.months.map(month => `${month} 月`).join('、'); return typeof text === 'function' ? text(months) : text }
    const readVersions = () => (source() && target() ? { fromRevision: source().revision, toRevision: target().revision } : null)
    const drift = () => {
      if (versions === null) return null
      const current = readVersions()
      return current !== null && (current.fromRevision !== versions.fromRevision || current.toRevision !== versions.toRevision) ? current : null
    }
    const draw = () => {
      box.body.replaceChildren()
      const form = el('div', 'md-form')
      const rules = el('ul', 'md-rules')
      for (const text of ['只转移尚未开始的未来月份目标，历史与已开始月份不受影响。', '实际值从不随目标转移。', '调入人员目标已存在的月份会被拒绝，不会覆盖。', '调出与调入都必须在该年度参与对应月份。', `当前可转移月份从 ${monthKey(next.year, next.month)} 起。`]) rules.append(el('li', '', text))
      form.append(rules)
      if (futureMonths.length === 0) { form.append(notice(`本年度没有可转移的未来月份（${planData.year}）。`, 'warn')); box.body.append(form); return }
      form.append(field('调出人员', selectBox({ options: eligible.map(person => ({ value: person.personId, label: `${person.displayName} · ${shortId(person.personId)} · r${person.revision}` })), value: fromPersonId, label: '调出人员', placeholder: '选择人员', onChange: value => { fromPersonId = value; versions = readVersions(); error = null; draw() } })))
      form.append(field('调入人员', selectBox({ options: eligible.map(person => ({ value: person.personId, label: `${person.displayName} · ${shortId(person.personId)} · r${person.revision}`, disabled: person.personId === fromPersonId })), value: toPersonId, label: '调入人员', placeholder: '选择人员', onChange: value => { toPersonId = value; versions = readVersions(); error = null; draw() } })))
      form.append(field('从月份', selectBox({ options: futureMonths.map(month => ({ value: month, label: monthKey(planData.year, month) })), value: fromMonth, label: '从月份', placeholder: '选择月份', onChange: value => { fromMonth = Number(value); draw() } })))
      form.append(field('至月份', selectBox({ options: futureMonths.map(month => ({ value: month, label: monthKey(planData.year, month), disabled: month < fromMonth })), value: throughMonth, label: '至月份', placeholder: '选择月份', onChange: value => { throughMonth = Number(value); draw() } })))
      if (versions !== null) form.append(el('p', 'md-hint', `提交将携带调出 r${versions.fromRevision} / 调入 r${versions.toRevision}（读取时的版本）。`))
      const driftNow = drift()
      if (driftNow !== null) {
        form.append(notice(`读取后版本已变化：调出 r${driftNow.fromRevision} / 调入 r${driftNow.toRevision}。`, 'warn'))
        form.append(button('采用新版本继续', () => { versions = readVersions(); draw() }, { tone: 'ghost' }))
      }
      form.append(field('原因（写入审计）', textArea({ value: transferReason, maxLength: yearLimits().maxReasonLength, label: '原因', onInput: e => { transferReason = e.target.value } })))
      box.body.append(form)
      if (fromPersonId && toPersonId) {
        const found = issues()
        if (found.length > 0) for (const issue of found) box.body.append(notice(issueText(issue), 'warn'))
        else {
          box.body.append(notice('校验通过，可提交转移。', 'ok'))
          const months = ALL_MONTHS.filter(month => month >= fromMonth && month <= throughMonth)
          const rows = months.filter(month => hasAmounts(planCell(fromPersonId, month))).map(month => {
            const cell = planCell(fromPersonId, month)
            return { cells: [`${month} 月`, formatWan(cell.salesTarget), formatWan(cell.profitTarget)] }
          })
          box.body.append(tableNode(['月份', '销售目标', '利润目标'], rows, { label: '转移窗口' }))
          box.body.append(el('p', 'md-hint', '转移后调出人员这些月份变为只读历史，调入人员获得可编辑的目标。'))
        }
      }
      if (error) box.body.append(notice(error.title, 'error'), error.detail ? el('p', 'md-hint', error.detail) : el('span'))
      const ready = fromPersonId && toPersonId && fromMonth > 0 && throughMonth > 0 && issues().length === 0 && drift() === null && versions !== null && transferReason.trim().length > 0 && !busy
      const actions = el('div', 'md-inline')
      actions.append(button('取消', () => box.close()), button(busy ? '提交中…' : '提交转移', () => void submit(), { tone: 'primary', disabled: !ready }))
      box.body.append(actions)
      if (error?.stale) box.body.append(button('重新读取计划', () => void loadPlan()))
    }
    async function submit() {
      if (busy || versions === null) return
      busy = true
      error = null
      draw()
      try {
        await client.write('POST', `${BASE}/transfers`, { body: { fromPersonId, toPersonId, fromMonth: monthKey(planData.year, fromMonth), throughMonth: monthKey(planData.year, throughMonth), fromRevision: versions.fromRevision, toRevision: versions.toRevision, reason: transferReason.trim() }, timeoutMs: 90_000 })
        box.close()
        planSaved = '目标转移已提交；计划正在重新读取。'
        version += 1
        await Promise.all([loadPlan(), loadOptions(), loadRoster()])
      } catch (caught) {
        error = goalFailure(caught)
        busy = false
        draw()
      }
    }
    draw()
    box.footer.append(button('关闭', () => box.close()))
    box.show()
  }
  // ---------------------------------------------------------------- dashboard tab
  function dashboardPanel() {
    const box = el('section', 'md-panel')
    const form = el('form', 'md-toolbar md-toolbar--wrap')
    form.addEventListener('submit', event => { event.preventDefault(); applyDashboard() })
    form.append(field('周期', selectBox({ options: [{ value: 'quarter', label: '按季度' }, { value: 'month', label: '按月份' }, { value: 'year', label: '全年' }], value: dash.mode, label: '周期', onChange: value => { dash.mode = value; render() } })))
    if (dash.mode === 'quarter') form.append(field('季度', selectBox({ options: QUARTERS.map(quarter => ({ value: quarter, label: `Q${quarter}` })), value: dash.quarter, label: '季度', onChange: value => { dash.quarter = Number(value); render() } })))
    if (dash.mode === 'month') form.append(field('月份', selectBox({ options: ALL_MONTHS.map(month => ({ value: month, label: `${month} 月` })), value: dash.month, label: '月份', onChange: value => { dash.month = Number(value); render() } })))
    form.append(field('人员（可多选，默认全部）', selectBox({ options: (options?.people ?? []).map(person => ({ value: person.personId, label: `${person.displayName}${person.state === 'inactive' ? '（停用）' : ''} · ${shortId(person.personId)}` })), value: dash.personIds, multiple: true, size: 4, label: '人员', onChange: value => { dash.personIds = value } }), 'md-field--tight'))
    const customRangeRow = el('div', 'md-inline')
    customRangeRow.append(
      textInput({ value: dash.from, type: 'date', label: '区间开始', onChange: e => { dash.from = e.target.value } }),
      textInput({ value: dash.to, type: 'date', label: '区间结束', onChange: e => { dash.to = e.target.value } }),
    )
    form.append(field('自定义区间', customRangeRow))
    form.append(field('图表指标', selectBox({ options: [{ value: 'sales', label: '销售额' }, { value: 'profit', label: '净利润' }], value: dash.metric, label: '图表指标', onChange: value => { dash.metric = value; render() } })))
    form.append(button('应用', null, { tone: 'primary' }))
    box.append(form)
    if (dash.validation) box.append(notice(dash.validation, 'error'))
    if (dashLoading && dashData === null) { box.append(el('p', 'md-hint', '正在读取目标看板…')); return box }
    if (dashError) {
      const view = goalFailure(dashError)
      if (view) {
        box.append(notice(`${view.title}${view.detail ? `：${view.detail}` : ''}`, 'error'))
        box.append(button('重试', () => void loadDashboard()))
        return box
      }
    }
    const data = dashData
    if (data === null) { box.append(empty('尚未读取', '点击“应用”读取当前范围。')); return box }
    const scope = data.scope ?? {}
    const actualScope = data.actualScope ?? {}
    const coverage = actualScope.coverage ?? {}
    const info = el('div', 'md-scopebar')
    info.append(chip(`${scope.month !== null ? `${scope.year}-${String(scope.month).padStart(2, '0')}` : scope.quarter !== null ? `${scope.year} Q${scope.quarter}` : `${scope.year} 全年`} · ${scope.periodStart} ~ ${scope.periodEnd}`))
    info.append(chip(`比较状态 ${({ completePeriod: '整期可比', toDateProgress: '截至今日进度', notStarted: '尚未开始', notComparable: '不可比' })[scope.comparisonState] ?? scope.comparisonState}`, scope.comparable ? '' : 'warn'))
    info.append(el('span', 'md-hint', `实际区间 ${actualScope.from ?? '—'} ~ ${actualScope.to ?? '—'} · 截止 ${actualScope.cutoff ?? '—'} · 覆盖 ${coverage.coveredDays ?? '—'}/${coverage.expectedDays ?? '—'}（${({ complete: '完整', partial: '部分', unavailable: '不可用', notStarted: '未开始' })[coverage.state] ?? coverage.state}）· 事实行 ${actualScope.mappedFactRows}/${actualScope.factRows}`))
    if ((coverage.missingDates ?? []).length > 0) info.append(notice(`缺失日期：${coverage.missingDates.slice(0, 12).join('、')}${coverage.missingDates.length > 12 ? '…' : ''}`, 'warn'))
    if (scope.comparisonReason) info.append(notice(scope.comparisonReason, 'warn'))
    box.append(info)
    for (const warning of data.warnings ?? []) box.append(notice(warning, 'warn'))
    if (data.currency?.unavailableReason) box.append(notice(`换汇说明：${data.currency.unavailableReason}`, 'warn'))
    const team = data.team ?? {}
    if ((team.peopleCount ?? 0) === 0) {
      box.append(notice('当前范围没有参与人员；目标合计与完成率不可用。', 'warn'))
      box.append(button('前往人员与年度名单', () => { tab = 'settings'; persist(); void loadRoster(); render() }, { tone: 'ghost' }))
    }
    const kpis = el('div', 'md-kpis')
    for (const [key, label] of [['sales', '销售额'], ['profit', '净利润']]) {
      const goal = team.goal ?? {}
      const actual = team.actual ?? {}
      const targetValue = key === 'sales' ? goal.salesTarget : goal.profitTarget
      const targetState = key === 'sales' ? goal.salesTargetState : goal.profitTargetState
      const incomplete = key === 'sales' ? (goal.incompleteSalesPeople ?? []) : (goal.incompleteProfitPeople ?? [])
      const actualValue = key === 'sales' ? actual.sales : actual.netProfit
      const knownValue = key === 'sales' ? actual.knownSalesSubtotal : actual.knownNetProfitSubtotal
      const diff = scope.comparable ? subtractDecimals(actualValue, targetValue) : null
      const item = el('article', 'md-kpi')
      item.append(el('h3', '', `${label}（CNY）`))
      const facts = el('dl', 'md-kv')
      for (const [name, value] of [
        ['目标', teamTargetText(targetValue, targetState, scope.comparable)],
        ['实际', actualValue !== null ? formatWan(actualValue) : ({ notStarted: '尚未开始', notParticipating: '不参与', partial: '部分覆盖', unknown: '实际未知' })[actual.state] ?? '未知'],
        ['差额', diff === null ? '—' : formatWan(diff)],
      ]) { const wrap = el('div'); wrap.append(el('dt', '', name), el('dd', isNegativeDecimal(diff) && name === '差额' ? 'md-neg' : '', value)); facts.append(wrap) }
      item.append(facts)
      if (targetValue === null && targetState === 'incomplete' && incomplete.length > 0) item.append(el('p', 'md-hint', `未填人员：${incomplete.map(personName).join('、')}`))
      if (actualValue === null && knownValue !== null) item.append(el('p', 'md-hint', `已知小计 ${formatWan(knownValue)}`))
      item.append(completionBar(key === 'sales' ? team.completion?.sales : team.completion?.netProfit, '完成率'))
      item.append(el('p', 'md-hint', `服务端汇总 ${team.peopleCount ?? 0} 人 · 不平均个人完成率`))
      kpis.append(item)
    }
    box.append(kpis)
    const peopleTable = (data.people ?? []).map(person => ({
      cells: [
        [el('strong', '', person.displayName), el('span', 'md-hint', `${shortId(person.personId)} · 参与 ${(person.participatingMonths ?? []).map(month => `${month}月`).join('、') || '无'}`)],
        completionBar(person.completion?.sales, '销售额'),
        completionBar(person.completion?.netProfit, '净利润'),
        ({ complete: '完整', partialCoverage: '部分覆盖', unknown: '实际未知', notParticipating: '不参与', notStarted: '尚未开始' })[person.actual?.state] ?? person.actual?.state,
      ],
      cls: '',
    }))
    box.append(el('h2', 'md-section__title', '人员完成情况'))
    box.append(peopleTable.length === 0 ? empty('当前范围没有人员') : tableNode(['人员', '销售额', '净利润', '实际状态'], peopleTable, { label: '人员完成情况' }))
    const series = monthSeries(data, dash.metric)
    if (scope.comparable && series.length > 0) {
      box.append(el('h2', 'md-section__title', `月度目标 / 实际（${dash.metric === 'sales' ? '销售额' : '净利润'}，W）`))
      box.append(monthChart(series))
      box.append(tableNode(['月份', '目标', '实际', '状态'], series.map(row => ({ cells: [`${row.month} 月`, row.targetKnown ? formatWan(row.target) : '目标未齐', row.actualState === 'known' ? formatWan(row.actual) : row.actualState === 'none' ? '尚未开始' : '实际未知', row.actualState === 'known' ? '完整' : row.actualState === 'none' ? '未开始' : '未知'] })), { label: '月度明细' }))
      box.append(el('p', 'md-hint', '月合计仅在参与人员全部已知该月时给出；缺值不补零。'))
    } else if (!scope.comparable) {
      box.append(notice('所选区间与目标月份不可比，只展示实际值，不计算完成率。', 'warn'))
      box.append(tableNode(['人员', '销售额', '净利润', '状态'], (data.people ?? []).map(person => ({ cells: [person.displayName, formatWan(person.actual?.sales), formatWan(person.actual?.netProfit), person.actual?.state ?? '—'] })), { label: '区间实际' }))
    }
    if ((data.currency?.rates ?? []).length > 0) {
      const details = el('details', 'md-fx')
      details.append(el('summary', '', `汇率证据（截至 ${data.currency.rateAsOf ?? '—'}）`), el('p', 'md-hint', data.currency.rateSource ?? '来源未注明'))
      const list = el('ul', 'md-plain')
      for (const rate of data.currency.rates) list.append(el('li', '', `${rate.currency} · ${rate.month} · ${rate.rate}（${rate.field ?? '字段未注明'}）`))
      details.append(list)
      box.append(details)
    }
    box.append(el('p', 'md-hint', '目标与完成率全部来自服务端聚合（CNY）；未填、零目标、实际未知、未开始与不可比是不同状态。'))
    return box
  }

  function monthChart(series) {
    const values = series.flatMap(row => [row.target, row.actual]).filter(value => value !== null).map(Number)
    const max = values.length === 0 ? 1 : Math.max(...values, 1)
    const svgNS = 'http://www.w3.org/2000/svg'
    const svg = document.createElementNS(svgNS, 'svg')
    svg.setAttribute('viewBox', `0 0 ${Math.max(320, series.length * 56)} 220`)
    svg.setAttribute('class', 'md-chart')
    svg.setAttribute('role', 'img')
    svg.setAttribute('aria-label', '每月目标与实际对比')
    const add = (type, attrs, text) => { const node = document.createElementNS(svgNS, type); for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value); if (text !== undefined) node.textContent = text; svg.append(node); return node }
    for (let line = 0; line < 4; line++) {
      const y = 20 + line * 45
      add('line', { x1: 44, y1: y, x2: series.length * 56 + 20, y2: y, stroke: '#e6ebf2', 'stroke-dasharray': '4 4' })
    }
    series.forEach((row, index) => {
      const x = 48 + index * 56
      for (const [value, offset, color] of [[row.target, 0, '#2563eb'], [row.actual, 22, '#10b981']]) {
        if (value === null) continue
        const height = Math.max(0, Math.min(160, (Number(value) / max) * 160))
        const bar = add('rect', { x: x + offset, y: 180 - height, width: 18, height, fill: color === '#2563eb' ? '#2563eb' : '#10b981' })
        const title = document.createElementNS(svgNS, 'title')
        title.textContent = `${row.month} 月 · ${color === '#2563eb' ? '目标' : '实际'} ${formatWan(value)}`
        bar.append(title)
      }
      add('text', { x: x + 8, y: 200, 'font-size': 10, fill: '#475569' }, `${row.month}月`)
    })
    const wrap = el('div', 'md-chartwrap')
    wrap.append(svg, el('p', 'md-hint', '蓝=目标，绿=实际；缺失月份留空，不绘制零值。'))
    return wrap
  }
  // ---------------------------------------------------------------- plan tab
  function planPanel() {
    const box = el('section', 'md-panel')
    const bar = el('div', 'md-toolbar md-toolbar--wrap')
    bar.append(field('季度', selectBox({ options: QUARTERS.map(quarter => ({ value: quarter, label: `Q${quarter}` })), value: planQuarter, label: '季度', disabled: saving, onChange: value => void guardedPlanChange(() => { planQuarter = Number(value) }) })))
    bar.append(field('人员', selectBox({ options: [{ value: '', label: '全部人员' }, ...(planData?.people ?? []).map(person => ({ value: person.personId, label: `${person.displayName} · ${shortId(person.personId)}` }))], value: planPerson, label: '人员', disabled: saving || planData === null, onChange: value => void guardedPlanChange(() => { planPerson = value }) })))
    bar.append(button('目标转移', () => openTransfer(), { disabled: planData === null || saving, title: '在两位人员之间转移未来月份目标' }))
    bar.append(button('重新读取', () => void loadPlan(), { disabled: saving || planLoading }))
    bar.append(button('前往人员与名单', () => { tab = 'settings'; persist(); void loadRoster(); render() }, { tone: 'ghost' }))
    box.append(bar)
    box.append(el('p', 'md-hint', '每月两个输入：销售目标、利润目标；金额单位为 W（万元），留空表示未填写，0 表示明确的零目标。季度与年度合计只读。'))
    if (planLoading && planData === null) { box.append(el('p', 'md-hint', '正在读取年度目标…')); return box }
    if (planError) {
      const view = goalFailure(planError)
      if (view) { box.append(notice(`${view.title}${view.detail ? `：${view.detail}` : ''}`, 'error'), button('重试', () => void loadPlan())); return box }
    }
    if (planData === null) { box.append(empty('尚未读取年度目标')); return box }
    const team = planData.team ?? {}
    const strip = el('div', 'md-scopebar')
    strip.append(chip(`团队年度目标 · 销售 ${teamTargetText(team.salesTarget, team.salesTargetState, true)} · 利润 ${teamTargetText(team.profitTarget, team.profitTargetState, true)}`))
    if ((team.incompleteSalesPeople ?? []).length + (team.incompleteProfitPeople ?? []).length > 0) strip.append(notice(`未填人员：${[...new Set([...(team.incompleteSalesPeople ?? []), ...(team.incompleteProfitPeople ?? [])])].map(personName).join('、')}`, 'warn'))
    strip.append(el('span', 'md-hint', `参与 ${team.peopleCount ?? 0} 人 · 每人每次携带计划版本（r）`))
    box.append(strip)
    if (planStale && saveError === null) box.append(notice('已保存，正在重新读取服务端合计。', 'info'))
    if (planSaved) box.append(notice(planSaved, 'ok'))
    if (planNotice) box.append(notice(planNotice, 'warn'))
    if (planData.transferHistory === 'notProvided') box.append(notice('服务端未提供已转移历史，界面不会声称转移历史完整。', 'warn'))
    const months = monthsOfQuarter(planQuarter)
    const people = (planData.people ?? []).filter(person => planPerson === '' || person.personId === planPerson)
    if (people.length === 0) { box.append(empty(`${planData.year} 年还没有参与人员`, '请在“人员与年度名单”中加入成员。')); return box }
    const table = el('table', 'md-grid')
    table.setAttribute('aria-label', `${planData.year} 年 Q${planQuarter} 目标录入`)
    const thead = el('thead')
    const headRow = el('tr')
    headRow.append(el('th', 'md-sticky', '人员'))
    for (const month of months) headRow.append(el('th', 'md-monthhead', `${month} 月`), el('th', 'md-monthhead', '利润'))
    headRow.append(el('th', 'md-total', `Q${planQuarter} 销售`), el('th', 'md-total', 'Q 利润'), el('th', 'md-total', '年销售'), el('th', 'md-total', '年利润'))
    thead.append(headRow)
    const sub = el('tr')
    sub.append(el('th', 'md-sticky', ''))
    for (const month of months) sub.append(el('th', 'md-sub', '销售'), el('th', 'md-sub', '利润'))
    for (let i = 0; i < 4; i++) sub.append(el('th', 'md-sub', ''))
    thead.append(sub)
    table.append(thead)
    const tbody = el('tbody')
    const totalText = (value, state, missing) => (value !== null ? formatWan(value) : state === 'notSelected' ? '未参与' : `缺 ${(missing ?? []).map(month => `${month}月`).join('、')}`)
    for (const person of people) {
      const tr = el('tr')
      const who = el('th', 'md-sticky')
      who.append(el('strong', '', person.displayName), el('span', 'md-hint', `${shortId(person.personId)} · r${person.revision}`))
      if (person.personState === 'inactive') who.append(chip('停用', 'warn'))
      if ((person.participatingMonths ?? []).length === 0) who.append(chip('仅历史', 'warn'))
      const missing = (person.months ?? []).filter(cell => months.includes(cell.month) && cell.state !== 'filled').length
      if (missing > 0) who.append(el('span', 'md-hint', `本季缺 ${missing} 格`))
      tr.append(who)
      for (const month of months) {
        const cell = planCell(person.personId, month)
        const transferred = (person.transferredMonths ?? []).find(item => item.month === month)
        if (transferred) {
          const td = el('td', 'md-cell md-cell--transferred')
          td.colSpan = 2
          td.textContent = `已转移至 ${personName(transferred.transferredToPersonId)} · 销售 ${formatWan(transferred.salesTarget)} / 利润 ${formatWan(transferred.profitTarget)}（只读）`
          tr.append(td)
          continue
        }
        if (cell === null) {
          const td = el('td', 'md-cell md-cell--off')
          td.colSpan = 2
          td.textContent = '本月不参与'
          tr.append(td)
          continue
        }
        for (const field of ['sales', 'profit']) {
          const td = el('td', 'md-cell')
          const key = draftKey(person.personId, month, field)
          const draft = drafts.get(key)
          const parsed = draft ? parseTargetInput(draft.text) : null
          const input = textInput({ value: draft ? draft.text : wanInputText(cellValue(cell, field)), placeholder: '未填写', label: `${person.displayName} ${month}月 ${field === 'sales' ? '销售' : '利润'}目标（W）`, disabled: saving })
          input.inputMode = 'decimal'
          if (draft) input.classList.add('md-input--dirty')
          if (draft?.conflict) input.classList.add('md-input--conflict')
          if (parsed && !parsed.ok) input.classList.add('md-input--invalid')
          input.title = draft ? (parsed && !parsed.ok ? { format: '格式不合法（仅数字，可带千分位）', negative: '不能为负数', scale: '小数位过多（最多 6 位 W，即 0.01 元）', range: '金额超出上限' }[parsed.error] : `将保存为 ${parsed.value ?? '空值'} 元`) : `当前 ${formatWan(cellValue(cell, field))}`
          input.addEventListener('input', event => editDraft(person.personId, month, field, event.target.value, true))
          td.append(input)
          tr.append(td)
        }
      }
      const quarterTotal = (person.quarters ?? []).find(item => item.quarter === planQuarter)
      tr.append(el('td', 'md-total', quarterTotal ? totalText(quarterTotal.salesTarget, quarterTotal.salesTargetState, quarterTotal.missingSalesMonths) : '—'))
      tr.append(el('td', 'md-total', quarterTotal ? totalText(quarterTotal.profitTarget, quarterTotal.profitTargetState, quarterTotal.missingProfitMonths) : '—'))
      tr.append(el('td', 'md-total', totalText(person.yearTotal.salesTarget, person.yearTotal.salesTargetState, person.yearTotal.missingSalesMonths)))
      tr.append(el('td', 'md-total', totalText(person.yearTotal.profitTarget, person.yearTotal.profitTargetState, person.yearTotal.missingProfitMonths)))
      tbody.append(tr)
    }
    table.append(tbody)
    const scroll = el('div', 'md-scroll')
    scroll.tabIndex = 0
    scroll.append(table)
    box.append(scroll)
    const conflicts = conflictKeys()
    if (conflicts.length > 0) {
      const block = el('div', 'md-notice md-notice--warn')
      block.append(el('strong', '', '重新读取后发现冲突，请逐项选择'))
      for (const key of conflicts) {
        const [personId, monthText, field] = key.split('|')
        const server = cellValue(planCell(personId, Number(monthText)), field)
        const line = el('div', 'md-inline')
        line.append(el('span', '', `${personName(personId)} · ${monthText} 月 · ${field === 'sales' ? '销售' : '利润'}：我的 ${drafts.get(key)?.text || '空'} / 服务端 ${formatWan(server)}`))
        line.append(button('保留我的', () => resolveConflict(key, true), { tone: 'ghost' }), button('使用服务端', () => resolveConflict(key, false), { tone: 'ghost' }))
        block.append(line)
      }
      box.append(block)
    }
    if (saveError) {
      box.append(notice(`${saveError.title}${saveError.detail ? `：${saveError.detail}` : ''}`, 'error'))
      if (saveError.stale) box.append(button('重新读取并保留修改', () => void loadPlan()))
      box.append(el('p', 'md-hint', '修改保留在页面上，不会被自动重试或覆盖。'))
    }
    const saveBar = el('div', 'md-savebar')
    const reasonInput = textInput({ value: reason, placeholder: '必填：本次修改原因（写入审计）', maxLength: yearLimits().maxReasonLength, label: '原因', disabled: saving || drafts.size === 0, onInput: e => { reason = e.target.value } })
    saveBar.append(field('原因', reasonInput, 'md-field--grow'))
    saveBar.append(el('span', drafts.size > 0 ? 'md-hint' : 'md-hint', drafts.size > 0 ? `待保存 ${drafts.size} 格 · Q${planQuarter}` : '没有未保存修改'))
    saveBar.append(button('放弃修改', () => { drafts.clear(); reason = ''; saveError = null; planNotice = ''; render() }, { disabled: drafts.size === 0 || saving }))
    const canSave = !saving && drafts.size > 0 && draftIssues().length === 0 && conflicts.length === 0 && reason.trim().length > 0
    saveBar.append(button(saving ? '保存中…' : `保存 Q${planQuarter}`, () => void savePlan(), { tone: 'primary', disabled: !canSave }))
    box.append(saveBar)
    return box
  }

  async function guardedPlanChange(apply) {
    if (drafts.size > 0) {
      const ok = await confirmBox({ title: '放弃未保存的目标修改？', lines: [`本季度还有 ${drafts.size} 个单元格未保存。`], label: '放弃并继续', danger: true })
      if (!ok) return
      drafts.clear(); reason = ''; saveError = null; planNotice = ''
    }
    apply()
    render()
  }

  // ---------------------------------------------------------------- settings tab
  function settingsPanel() {
    const box = el('section', 'md-panel')
    const people = el('div', 'md-card')
    const peopleHead = el('div', 'md-card__head')
    peopleHead.append(el('h2', 'md-card__title', '人员目录与来源身份'))
    people.append(peopleHead)
    const peopleBody = el('div', 'md-card__body')
    people.append(peopleBody)
    peopleBody.append(el('p', 'md-hint', '人员是稳定 personId；名称只是标签。销售实际值只按（来源账号 + 历史负责人 + 月份窗口）精确认领，同名不合并。'))
    const observed = options?.observed
    if (observed?.state === 'unavailable') peopleBody.append(notice(`观测身份不可用：${observed.unavailableReason ?? '原因未提供'}`, 'warn'))
    else if (observed?.state === 'empty') peopleBody.append(notice('尚未观测到可认领的来源负责人。', 'warn'))
    if (observed?.truncated) peopleBody.append(notice('观测身份列表已截断。', 'warn'))
    if (peopleNotice) peopleBody.append(notice(peopleNotice, 'ok'))
    if (peopleError) peopleBody.append(notice(`${peopleError.title}${peopleError.detail ? `：${peopleError.detail}` : ''}`, 'error'))
    const createForm = el('div', 'md-toolbar md-toolbar--wrap')
    createForm.append(field('新人员名称', textInput({ value: newName, maxLength: yearLimits().maxDisplayNameLength, label: '新人员名称', onInput: e => { newName = e.target.value } })))
    createForm.append(field('原因', textInput({ value: newReason, maxLength: yearLimits().maxReasonLength, label: '原因', onInput: e => { newReason = e.target.value } }), 'md-field--grow'))
    createForm.append(button(creating ? '创建中…' : '新增人员', () => void createPerson(), { tone: 'primary', disabled: creating || newName.trim() === '' || newReason.trim() === '' }))
    peopleBody.append(createForm)
    const nameCounts = new Map()
    for (const person of options?.people ?? []) nameCounts.set(person.displayName, (nameCounts.get(person.displayName) ?? 0) + 1)
    if ((options?.people ?? []).length === 0) peopleBody.append(empty('还没有人员', '新增人员后可在年度名单中启用参与月份。'))
    else {
      const rows = (options?.people ?? []).map(person => {
        const claims = el('div', 'md-stack')
        if ((person.sourceIdentities ?? []).length === 0) claims.append(el('span', 'md-hint', '未认领任何来源身份（实际值不会归属）'))
        for (const identity of person.sourceIdentities ?? []) {
          const line = el('div', 'md-inline')
          line.append(el('span', identity.toMonth !== null ? 'md-hint' : '', `账号 ${identity.sourceAccount} · 负责人 ${identity.ownerName} · ${identity.fromMonth} → ${identity.toMonth ?? '仍然有效'}`))
          if (identity.toMonth === null) line.append(button('结束', () => openPersonDialog(person, 'end', identity), { tone: 'ghost' }))
          claims.append(line)
        }
        const who = el('div', 'md-stack')
        who.append(el('strong', '', person.displayName), el('span', 'md-hint', `${shortId(person.personId)} · r${person.revision} · ${PERSON_STATES[person.state] ?? person.state}`))
        if ((nameCounts.get(person.displayName) ?? 0) > 1) who.append(chip('同名，请按 ID 区分', 'warn'))
        const actions = el('div', 'md-inline')
        actions.append(button('编辑', () => openPersonDialog(person, 'rename', null), { tone: 'ghost' }), button('新增来源身份', () => openPersonDialog(person, 'identity', null), { tone: 'ghost' }))
        return { cells: [who, claims, actions] }
      })
      peopleBody.append(tableNode(['人员', '来源身份', '操作'], rows, { label: '人员目录' }))
    }
    box.append(people)
    const roster = el('div', 'md-card')
    const rosterHead = el('div', 'md-card__head')
    rosterHead.append(el('h2', 'md-card__title', `${year ?? ''} 年度名单`), el('span', 'md-hint', '年度彼此独立；新增成员默认参与 12 个月'))
    roster.append(rosterHead)
    const rosterBody = el('div', 'md-card__body')
    roster.append(rosterBody)
    if (rosterLoading && rosterData === null) rosterBody.append(el('p', 'md-hint', '正在读取年度名单…'))
    if (rosterError) {
      const view = goalFailure(rosterError)
      if (view) rosterBody.append(notice(`${view.title}${view.detail ? `：${view.detail}` : ''}`, 'error'), button('重试', () => void loadRoster()))
    }
    if (rosterData !== null) {
      if (rosterNotice) rosterBody.append(notice(rosterNotice, 'ok'))
      if (rosterError2) rosterBody.append(notice(`${rosterError2.title}${rosterError2.detail ? `：${rosterError2.detail}` : ''}`, 'error'))
      if (planData === null) rosterBody.append(notice('年度目标未读取，无法提前判断哪些月份仍含目标金额。', 'warn'))
      const blocked = blockedRoster()
      const rows = (rosterData.directory ?? []).map(entry => {
        const months = effectiveMonths(entry.personId)
        const member = checkbox(months.length > 0 ? '参与' : '不参与', months.length > 0, on => setRoster(entry.personId, on ? ALL_MONTHS : []), { disabled: rosterSaving || (entry.state === 'inactive' && !entry.inYear), label: `${entry.displayName} 参与 ${year}` })
        const chips = el('div', 'md-months')
        for (const month of ALL_MONTHS) {
          const on = months.includes(month)
          const isBlocked = (blocked.get(entry.personId) ?? []).includes(month)
          const chipButton = button(String(month), () => {
            if (months.length === 0) return
            setRoster(entry.personId, on ? months.filter(item => item !== month) : [...months, month])
          }, { tone: on ? 'primary' : 'ghost', disabled: rosterSaving || months.length === 0, title: isBlocked ? '该月份仍含目标金额，移除会被服务端拒绝' : '' })
          if (isBlocked) chipButton.classList.add('md-chipbtn--blocked')
          chips.append(chipButton)
        }
        const who = el('div', 'md-stack')
        who.append(el('strong', '', entry.displayName), el('span', 'md-hint', `${shortId(entry.personId)} · ${PERSON_STATES[entry.state] ?? entry.state}${entry.inYear ? ' · 已在名单' : ' · 新成员'}`))
        if ((blocked.get(entry.personId) ?? []).length > 0) who.append(notice(`仍含目标：${blocked.get(entry.personId).map(month => `${month}月`).join('、')}`, 'warn'))
        return { cells: [who, member, chips], cls: rosterDrafts.has(entry.personId) ? 'md-row--dirty' : '' }
      })
      rosterBody.append(rows.length === 0 ? empty('人员目录为空', '请先新增人员。') : tableNode(['人员', `${year} 成员`, '参与月份'], rows, { label: '年度名单' }))
      rosterBody.append(el('p', 'md-hint', '移除只影响该年度及之后的参与；历史目标与审计不删除，已含目标金额的月份不能被移除。'))
      const saveBar = el('div', 'md-savebar')
      saveBar.append(field('原因', textInput({ value: rosterReason, maxLength: rosterData.limits?.maxReasonLength ?? yearLimits().maxReasonLength, label: '原因', disabled: rosterSaving || rosterDrafts.size === 0, onInput: e => { rosterReason = e.target.value } }), 'md-field--grow'))
      saveBar.append(el('span', 'md-hint', rosterDrafts.size > 0 ? `待保存 ${rosterDrafts.size} 人` : '没有未保存修改'))
      saveBar.append(button('放弃修改', () => { rosterDrafts.clear(); rosterReason = ''; rosterError2 = null; rosterNotice = ''; render() }, { disabled: rosterDrafts.size === 0 || rosterSaving }))
      const canSave = !rosterSaving && rosterDrafts.size > 0 && blocked.size === 0 && rosterReason.trim().length > 0
      saveBar.append(button(rosterSaving ? '保存中…' : '保存名单', () => void saveRoster(), { tone: 'primary', disabled: !canSave }))
      rosterBody.append(saveBar)
    }
    box.append(roster)
    return box
  }
  // ---------------------------------------------------------------- audit tab
  const auditDetail = row => {
    const list = value => (Array.isArray(value) ? value : [])
    const texts = value => list(value).filter(item => typeof item === 'string' || typeof item === 'number').map(String)
    const moneyRows = value => list(value).filter(item => item && typeof item.month === 'number').map(item => ({ month: item.month, sales: item.salesTarget ?? null, profit: item.profitTarget ?? null }))
    const claims = value => list(value?.claims).filter(item => item && typeof item === 'object').map(item => ({ mappingId: item.mappingId ?? '', sourceAccount: item.sourceAccount ?? '', ownerName: item.ownerName ?? '', fromMonth: item.fromMonth ?? '', toMonth: item.toMonth ?? null }))
    if (row.action === 'personCreated' || row.action === 'personUpdated') {
      const before = row.before ?? {}, after = row.after ?? {}
      return { kind: 'person', lines: [`${before.displayName ?? '—'} / ${PERSON_STATES[before.state] ?? before.state ?? '—'} → ${after.displayName ?? '—'} / ${PERSON_STATES[after.state] ?? after.state ?? '—'}`] }
    }
    if (row.action === 'sourceIdentityAdded' || row.action === 'sourceIdentityEnded') {
      const after = claims(row.after), before = claims(row.before)
      return { kind: 'claims', before, after }
    }
    if (row.action === 'rosterChanged') {
      const before = list(row.before?.months).filter(month => typeof month === 'number')
      const after = list(row.after?.months).filter(month => typeof month === 'number')
      return { kind: 'roster', before, after, added: after.filter(month => !before.includes(month)), removed: before.filter(month => !after.includes(month)) }
    }
    if (row.action === 'targetsSaved') {
      const before = moneyRows(row.before?.months), after = moneyRows(row.after?.months)
      const months = [...new Set([...before.map(item => item.month), ...after.map(item => item.month)])].sort((a, b) => a - b)
      return { kind: 'targets', rows: months.map(month => ({ month, before: before.find(item => item.month === month) ?? null, after: after.find(item => item.month === month) ?? null })) }
    }
    if (row.action === 'transferOut' || row.action === 'transferIn') {
      const after = row.after ?? {}
      return { kind: 'transfer', transferId: after.transferId ?? null, fromMonth: after.fromMonth ?? null, throughMonth: after.throughMonth ?? null, cells: moneyRows(after.cells), before: moneyRows(row.before?.months) }
    }
    const entries = []
    for (const [label, value] of [['before', row.before], ['after', row.after]]) {
      if (value !== null && typeof value === 'object' && !Array.isArray(value)) for (const [key, item] of Object.entries(value)) entries.push([`${label}.${key}`, typeof item === 'object' ? JSON.stringify(item) : String(item)])
    }
    return { kind: 'raw', entries }
  }

  const auditActionLabel = action => ({ personCreated: '新增人员', personUpdated: '更新人员', sourceIdentityAdded: '新增来源身份', sourceIdentityEnded: '结束来源身份', rosterChanged: '调整年度名单', targetsSaved: '保存目标', transferOut: '目标转出', transferIn: '目标转入' })[action] ?? action
  const monthText = months => (months.length === 0 ? '无' : months.map(month => `${month}月`).join('、'))

  function auditPanel() {
    const box = el('section', 'md-panel')
    const bar = el('div', 'md-toolbar md-toolbar--wrap')
    bar.append(checkbox(`仅 ${year ?? ''} 年`, audit.scopeYear, on => { audit.scopeYear = on; audit.offset = 0; persist(); void loadAudit() }))
    bar.append(field('人员', selectBox({ options: [{ value: '', label: '全部人员' }, ...(options?.people ?? []).map(person => ({ value: person.personId, label: `${person.displayName} · ${shortId(person.personId)}` }))], value: audit.personId, label: '人员', onChange: value => { audit.personId = value; audit.offset = 0; persist(); void loadAudit() } })))
    const actions = (auditData?.actions ?? []).length > 0 ? auditData.actions : ['personCreated', 'personUpdated', 'sourceIdentityAdded', 'sourceIdentityEnded', 'rosterChanged', 'targetsSaved', 'transferOut', 'transferIn']
    bar.append(field('动作', selectBox({ options: [{ value: '', label: '全部动作' }, ...actions.map(action => ({ value: action, label: auditActionLabel(action) }))], value: audit.action, label: '动作', onChange: value => { audit.action = value; audit.offset = 0; persist(); void loadAudit() } })))
    const sizes = [25, 50, 100].filter(size => size <= yearLimits().maxAuditPageSize)
    bar.append(field('每页', selectBox({ options: sizes.map(size => ({ value: size, label: String(size) })), value: audit.limit, label: '每页条数', onChange: value => { audit.limit = Number(value); audit.offset = 0; persist(); void loadAudit() } })))
    bar.append(button('刷新', () => void loadAudit(), { disabled: auditLoading }))
    box.append(bar)
    box.append(el('p', 'md-hint', `操作者由服务端固定为 ${options?.actor ?? '服务端'}；历史记录只读，不含实际值重算。`))
    if (auditLoading && auditData === null) { box.append(el('p', 'md-hint', '正在读取变更历史…')); return box }
    if (auditError) {
      const view = goalFailure(auditError)
      if (view) { box.append(notice(`${view.title}${view.detail ? `：${view.detail}` : ''}`, 'error'), button('重试', () => void loadAudit())); return box }
    }
    if (auditData === null) { box.append(empty('尚未读取变更历史')); return box }
    if ((auditData.rows ?? []).length === 0) { box.append(empty('没有匹配的变更记录', '调整筛选条件后重试。')); return box }
    const list = el('ol', 'md-audit')
    for (const row of auditData.rows) {
      const item = el('li', 'md-audit__row')
      const head = el('div', 'md-inline')
      head.append(el('time', '', formatMoment(row.occurredAt)), chip(auditActionLabel(row.action)), el('strong', '', row.personId === null ? '—' : `${row.personDisplayName ?? shortId(row.personId)} (${shortId(row.personId)})`))
      if (row.relatedPersonId) head.append(el('span', '', `→ ${row.relatedPersonDisplayName ?? shortId(row.relatedPersonId)}`))
      head.append(el('span', 'md-hint', `${row.year ?? '无年度'}${row.month ? ` · ${row.month} 月` : ''}${row.revision !== null ? ` · r${row.revision}` : ''} · #${row.auditId} · ${row.actor === 'local-preview' ? '本机预览操作者' : row.actor}`))
      item.append(head, el('p', 'md-audit__reason', `原因：${row.reason ?? '—'}`))
      const expanded = audit.expanded.has(row.auditId)
      item.append(button(expanded ? '收起变更' : '查看变更', () => { if (expanded) audit.expanded.delete(row.auditId); else audit.expanded.add(row.auditId); render() }, { tone: 'ghost' }))
      if (expanded) item.append(auditChange(auditDetail(row)))
      list.append(item)
    }
    box.append(list)
    const pagerRow = el('div', 'md-pager')
    const pageNumber = Math.floor(audit.offset / audit.limit) + 1
    pagerRow.append(el('span', 'md-hint', `第 ${pageNumber} 页 · 本页 ${auditData.rows.length} 条`), button('上一页', () => { audit.offset = Math.max(0, audit.offset - audit.limit); persist(); void loadAudit() }, { disabled: audit.offset === 0 || auditLoading }), button('下一页', () => { audit.offset += audit.limit; persist(); void loadAudit() }, { disabled: !auditData.hasMore || auditLoading }))
    box.append(pagerRow)
    return box
  }

  function auditChange(detail) {
    const wrap = el('div', 'md-audit__change')
    if (detail.kind === 'targets') {
      wrap.append(tableNode(['月份', '销售目标（前 → 后）', '利润目标（前 → 后）'], detail.rows.map(row => ({ cells: [`${row.month} 月`, `${row.before ? formatWan(row.before.sales) : '空'} → ${row.after ? formatWan(row.after.sales) : '空'}`, `${row.before ? formatWan(row.before.profit) : '空'} → ${row.after ? formatWan(row.after.profit) : '空'}`] }))))
    } else if (detail.kind === 'roster') {
      wrap.append(el('p', '', `原名单：${monthText(detail.before)}`), el('p', '', `新名单：${monthText(detail.after)}`))
      if (detail.added.length > 0) wrap.append(el('p', 'md-ok', `+ ${monthText(detail.added)}`))
      if (detail.removed.length > 0) wrap.append(el('p', 'md-neg', `− ${monthText(detail.removed)}`))
    } else if (detail.kind === 'claims') {
      if (detail.before.length > 0) wrap.append(el('p', '', '原认领：'), el('ul', 'md-plain', ''))
      const beforeList = el('ul', 'md-plain')
      for (const claim of detail.before) beforeList.append(el('li', '', `${claim.sourceAccount} · ${claim.ownerName} · ${claim.fromMonth} → ${claim.toMonth ?? '仍然有效'}`))
      if (detail.before.length > 0) wrap.append(beforeList)
      wrap.append(el('p', '', '新认领：'))
      const afterList = el('ul', 'md-plain')
      for (const claim of detail.after) afterList.append(el('li', '', `${claim.sourceAccount} · ${claim.ownerName} · ${claim.fromMonth} → ${claim.toMonth ?? '仍然有效'}`))
      wrap.append(afterList)
    } else if (detail.kind === 'person') {
      wrap.append(el('p', '', detail.lines.join('；')))
    } else if (detail.kind === 'transfer') {
      wrap.append(el('p', '', `转移窗口 ${detail.fromMonth ?? '—'} ~ ${detail.throughMonth ?? '—'}${detail.transferId ? ` · ${detail.transferId}` : ''}`))
      if (detail.cells.length > 0) wrap.append(tableNode(['月份', '销售目标', '利润目标'], detail.cells.map(cell => ({ cells: [`${cell.month} 月`, formatWan(cell.sales), formatWan(cell.profit)] }))))
      if (detail.before.length > 0) wrap.append(el('p', 'md-hint', `转移前该人员另有 ${detail.before.length} 个单元格记录`))
    } else {
      const dl = el('dl', 'md-kv')
      for (const [label, value] of detail.entries) { const row = el('div'); row.append(el('dt', '', label), el('dd', '', value)); dl.append(row) }
      wrap.append(dl)
    }
    return wrap
  }

  // ---------------------------------------------------------------- shell
  function loadTabData() {
    if (tab === 'dashboard') void loadDashboard()
    else if (tab === 'plan') void loadPlan()
    else if (tab === 'settings') void Promise.all([loadRoster(), loadPlan()])
    else void loadAudit()
  }

  function selectTab(next) {
    if (tab === next) return
    tab = next
    persist()
    loadTabData()
    render()
  }

  async function selectYear(next) {
    const value = Number(next)
    if (options === null || !Number.isInteger(value) || value < yearLimits().yearFrom || value > yearLimits().yearTo || value === year) return
    if (anyDirty()) {
      const ok = await confirmBox({ title: `切换到 ${value} 年并放弃未保存修改？`, lines: [`目标草稿 ${drafts.size} 格、名单调整 ${rosterDrafts.size} 人未保存。`], label: '放弃并切换', danger: true })
      if (!ok) { render(); return }
    }
    drafts.clear(); rosterDrafts.clear(); reason = ''; rosterReason = ''
    saveError = null; planNotice = ''; planSaved = ''; rosterError2 = null; rosterNotice = ''
    planData = null; rosterData = null; auditData = null; dashData = null
    year = value
    if (tab === 'plan') planQuarter = value === options.currentYear ? options.currentQuarter : 1
    dash.quarter = value === options.currentYear ? options.currentQuarter : 1
    dash.month = value === options.currentYear ? options.currentMonth : 1
    persist()
    loadTabData()
    render()
  }

  function render() {
    if (host === null || scope === null || !scope.alive) return
    const page = el('div', 'md-page')
    const head = el('header', 'md-pagehead')
    const actions = el('div', 'md-inline')
    if (options !== null) {
      actions.append(chip(`操作者 ${options.actor}`, ''))
      actions.append(el('span', 'md-hint', `业务日 ${options.businessDate}（${options.businessTimeZone}）· 截止 ${options.lastElapsedDay} · 币种 ${options.currencyCode}`))
    }
    const yearSelect = selectBox({ options: yearChoices().map(value => ({ value, label: String(value) })), value: year ?? '', label: '年度', onChange: value => void selectYear(value) })
    actions.append(field('年度', yearSelect))
    const summary = yearSummary()
    actions.append(el('span', 'md-hint', summary ? `${summary.year} 年：${summary.people} 人 · ${summary.participatingPeople} 人参与` : '本年度尚无名单'))
    if (anyDirty()) actions.append(chip('有未保存修改', 'warn'))
    head.append(el('h1', 'md-pagehead__title', '业绩目标'), el('span', 'md-hint', 'CNY 目标 · 服务端聚合 · 版本校验 · 写入需原因'), actions)
    page.append(head)
    const tabs = el('div', 'md-tabs')
    for (const [key, label] of TABS) tabs.append(button(label, () => selectTab(key), { tone: tab === key ? 'primary' : 'ghost' }))
    page.append(tabs)
    if (optionsError) {
      const view = goalFailure(optionsError)
      if (view) {
        page.append(notice(`${view.title}${view.detail ? `：${view.detail}` : ''}`, 'error'), button('重试读取', () => void loadOptions()))
        host.replaceChildren(page)
        return
      }
    }
    if (options === null || year === null) { page.append(el('p', 'md-hint', '正在读取目标模块…')); host.replaceChildren(page); return }
    for (const note of options.notes ?? []) page.append(el('p', 'md-hint', note))
    if (tab === 'dashboard') page.append(dashboardPanel())
    else if (tab === 'plan') page.append(planPanel())
    else if (tab === 'settings') page.append(settingsPanel())
    else page.append(auditPanel())
    page.append(el('p', 'md-hint', '目标金额与完成率以服务端返回为准；未填、零目标、实际未知、未开始与不可比是不同状态，永不当作 0。'))
    host.replaceChildren(page)
    syncUnloadGuard()
  }

  function restore() {
    const saved = url.read()
    tab = TABS.some(([key]) => key === saved.tab) ? saved.tab : 'dashboard'
    year = saved.year && /^\d{4}$/.test(saved.year) ? Number(saved.year) : null
    dash.mode = ['quarter', 'month', 'year'].includes(saved.mode) ? saved.mode : 'quarter'
    dash.quarter = QUARTERS.includes(Number(saved.q)) ? Number(saved.q) : 1
    dash.month = ALL_MONTHS.includes(Number(saved.m)) ? Number(saved.m) : 1
    dash.personIds = String(saved.people ?? '').split(',').filter(Boolean)
    dash.from = saved.from ?? ''
    dash.to = saved.to ?? ''
    dash.metric = saved.metric === 'profit' ? 'profit' : 'sales'
    planQuarter = QUARTERS.includes(Number(saved.pq)) ? Number(saved.pq) : 1
    planPerson = saved.pp ?? ''
    audit.scopeYear = saved.ay !== '0'
    audit.personId = saved.ap ?? ''
    audit.action = saved.aa ?? ''
    audit.limit = [25, 50, 100].includes(Number(saved.al)) ? Number(saved.al) : 25
    audit.offset = Math.max(0, Number(saved.ao ?? 0) || 0)
  }

  // Optional page contract: the shell awaits canLeave() before stop() and before undoing a declined
  // hash/query change. Only in-flight writes and real unsaved drafts (goal cells, roster rows) ask.
  async function canLeave() {
    if (scope === null) return true
    const inFlight = saving ? '目标' : rosterSaving ? '名单' : creating ? '人员' : null
    if (inFlight !== null) {
      return confirmBox({
        title: '写入结果尚未确认，仍要离开？',
        lines: [`${inFlight}保存请求仍在进行中；离开后无法确认服务端是否已写入，请先在变更历史中核对。`],
        label: '仍然离开', danger: true,
      })
    }
    if (!anyDirty()) return true
    const uncertain = [saveError, rosterError2].find(error => error?.kind === 'timeout' || error?.kind === 'network') ?? null
    const lines = [`目标草稿 ${drafts.size} 格、名单调整 ${rosterDrafts.size} 人未保存。`]
    if (uncertain !== null) lines.push(`上次保存结果未确认（${uncertain.title}），离开前请先在变更历史中核对。`)
    return confirmBox({
      title: '离开页面并放弃未保存修改？',
      lines,
      label: '放弃并离开', danger: true,
    })
  }

  return {
    enter() {
      if (scope !== null) return
      scope = createScope()
      host = el('div', 'md-host')
      main.append(host)
      restore()
      render()
      void (async () => {
        await loadOptions()
        if (options !== null) {
          if (year === null) year = options.currentYear
          if (year === options.currentYear) { dash.quarter = dash.quarter || options.currentQuarter; planQuarter = planQuarter || options.currentQuarter }
          persist()
          loadTabData()
        }
        render()
      })()
    },
    stop() {
      if (scope === null) return
      scope.stop()
      scope = null
      if (unloadBound) { window.removeEventListener('beforeunload', beforeUnload); unloadBound = false }
      closeDialogs()
      host?.remove()
      host = null
      options = null; optionsError = null; year = null; tab = 'dashboard'; version = 0
      dashData = null; dashError = null; dashLoading = false
      planData = null; planError = null; planLoading = false; drafts = new Map(); reason = ''; saving = false; saveError = null; planStale = false; planNotice = ''; planSaved = ''
      rosterData = null; rosterError = null; rosterDrafts = new Map(); rosterReason = ''; rosterSaving = false; rosterError2 = null; rosterNotice = ''
      auditData = null; auditError = null; auditLoading = false; audit = { scopeYear: true, personId: '', action: '', limit: 25, offset: 0, expanded: new Set() }
      peopleNotice = ''; peopleError = null; creating = false; newName = ''; newReason = ''
      transferOpen = false
    },
    canLeave,
  }
}