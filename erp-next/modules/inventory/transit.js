// FBA shipment transit (FBA 运输时效): one GET /api/fba-transit per applied query.
// Contract: frontend/src/api/fbaTransit.ts, types/fbaTransit.ts. The definition block is fixed by contract;
// a null average is "no sample" and is never rendered as zero days.
import { el, button, chip, note, root, card, seg, num, count, text, table, pager, field, bars, saveUrl, params, provenance, scopes, addDays, todayIso, isIsoDate } from './shared.js'

const HASH = 'transit'
const REGIONS = [['all', '全部'], ['UK', 'UK'], ['EU', 'EU']]
const MODES = [['all', '全部'], ['truck', '卡车'], ['rail', '铁路'], ['sea', '海运']]
const WINDOWS = [[30, '30 天'], [60, '60 天']]
const PAGE_SIZES = [25, 50, 100]

export const defaultEndDate = () => addDays(todayIso(), -1)

export function defaults() {
  return { endDate: defaultEndDate(), region: 'all', mode: 'all', windowDays: 30, page: 1, pageSize: 50 }
}

export function transitPath(q) {
  return `/api/fba-transit?${new URLSearchParams({
    endDate: q.endDate, region: q.region, mode: q.mode, windowDays: String(q.windowDays), page: String(q.page), pageSize: String(q.pageSize),
  }).toString()}`
}

/** The echo mirrors the request key by key; the fixed definition block is checked too. */
export function checkTransit(raw, requested) {
  const echo = raw?.queryEcho
  if (!echo) throw new Error('响应缺少 queryEcho，无法确认运输时效范围')
  for (const key of Object.keys(requested)) {
    if (String(echo[key]) !== String(requested[key])) throw new Error(`响应回显与请求不一致（${key}），未渲染`)
  }
  const definition = raw?.definition
  if (!definition) throw new Error('响应缺少 definition，无法确认口径')
  if (definition.startField !== 'confirmShipmentDate' || definition.endField !== 'receivingAt') throw new Error('运输时效口径与合同不一致，未渲染')
  if (definition.unit !== 'calendarDays' || definition.weighting !== 'shipment' || definition.dateBasis !== 'receivedDate') throw new Error('运输时效单位/权重/日期基准与合同不一致，未渲染')
  if (!Array.isArray(raw.rows) || !Array.isArray(raw.summary)) throw new Error('响应缺少 rows/summary，未渲染')
}

export function windowStart(endDate, days) {
  return addDays(endDate, -(days - 1))
}

export function createTransit(main, read) {
  let active = false
  let applied = defaults()
  let draft = defaults()
  let data = null
  let error = ''
  let request = null
  let revision = 0

  const issues = () => {
    const list = []
    if (!isIsoDate(draft.endDate)) list.push('结束日期格式应为 YYYY-MM-DD')
    else if (draft.endDate > defaultEndDate()) list.push(`结束日期不能晚于 ${defaultEndDate()}（业务时间的前一天）`)
    return list
  }

  function stop() {
    active = false
    request?.abort()
    revision++
  }

  function writeUrl() {
    saveUrl(HASH, {
      'tr.end': applied.endDate === defaultEndDate() ? '' : applied.endDate,
      'tr.region': applied.region === 'all' ? '' : applied.region,
      'tr.mode': applied.mode === 'all' ? '' : applied.mode,
      'tr.win': applied.windowDays === 30 ? '' : String(applied.windowDays),
      'tr.page': applied.page > 1 ? String(applied.page) : '',
      'tr.size': applied.pageSize !== 50 ? String(applied.pageSize) : '',
    })
  }

  function restore() {
    const search = params()
    const end = search.get('tr.end')
    applied = {
      endDate: isIsoDate(end) && end <= defaultEndDate() ? end : defaultEndDate(),
      region: REGIONS.some(([value]) => value === search.get('tr.region')) ? search.get('tr.region') : 'all',
      mode: MODES.some(([value]) => value === search.get('tr.mode')) ? search.get('tr.mode') : 'all',
      windowDays: WINDOWS.some(([value]) => String(value) === search.get('tr.win')) ? Number(search.get('tr.win')) : 30,
      page: Math.max(1, Number(search.get('tr.page')) || 1),
      pageSize: PAGE_SIZES.includes(Number(search.get('tr.size'))) ? Number(search.get('tr.size')) : 50,
    }
    draft = { ...applied }
  }

  async function load() {
    if (!active) return
    const id = ++revision
    request?.abort()
    request = new AbortController()
    data = null
    error = ''
    writeUrl()
    render()
    const requested = { ...applied }
    try {
      const raw = await read(transitPath(requested), null, request.signal)
      if (id !== revision || !active) return
      checkTransit(raw, requested)
      data = raw
      render()
    } catch (issue) {
      if (id !== revision || issue.name === 'AbortError') return
      error = issue.message
      render()
    }
  }

  function filterForm() {
    const form = el('form', 'inv-filters')
    const message = el('span', 'inv-hint', '')
    const end = el('input')
    end.type = 'date'
    end.value = draft.endDate
    end.addEventListener('change', () => { draft.endDate = end.value; message.textContent = '筛选尚未应用'; render() })
    const regions = seg(REGIONS, draft.region, value => { draft.region = value; message.textContent = '筛选尚未应用'; render() }, '区域')
    const modes = seg(MODES, draft.mode, value => { draft.mode = value; message.textContent = '筛选尚未应用'; render() }, '运输方式')
    const windows = seg(WINDOWS, draft.windowDays, value => { draft.windowDays = value; message.textContent = `明细窗口切换为 ${value} 天（汇总始终显示两个窗口）`; render() }, '明细窗口')
    const apply = el('button', 'btn primary', '应用查询')
    apply.type = 'submit'
    const blocked = issues()
    apply.disabled = blocked.length > 0
    form.append(field('收货截止日', end, `不晚于 ${defaultEndDate()}`), field('区域', regions), field('运输方式', modes),
      field('明细窗口', windows, '窗口只影响明细行；汇总同时显示 30/60 天'), apply,
      button('放弃改动', () => { draft = { ...applied }; render() }),
      button('重置', () => { draft = defaults(); render() }),
      message)
    for (const issue of blocked) form.append(note(issue, 'error'))
    form.addEventListener('submit', event => {
      event.preventDefault()
      if (issues().length) return
      applied = { ...draft, page: 1 }
      load()
    })
    form.addEventListener('keydown', event => {
      if (event.ctrlKey && event.key === 'Enter') { event.preventDefault(); form.requestSubmit() }
    })
    return form
  }

  function statCell(stat) {
    if (!stat) return el('span', 'inv-hint', '未返回')
    const box = el('div', 'inv-total')
    box.append(el('span', 'inv-num', stat.averageDays === null || stat.averageDays === undefined ? '无样本' : `${num(stat.averageDays, 2)} 天`))
    box.append(el('small', 'inv-hint', `样本 ${count(stat.count)} 票`))
    return box
  }

  function render() {
    if (!active) return
    const box = root()
    box.append(filterForm())
    if (error) {
      // The retry control re-runs the applied query only.
      box.append(note(error, 'error'), button('重试', load))
      main.replaceChildren(box)
      return
    }
    if (!data) {
      box.append(el('div', 'inv-state', '正在读取运输时效…'))
      main.replaceChildren(box)
      return
    }
    const quality = data.quality || {}
    box.append(scopes([
      chip(`收货窗口 ${windowStart(data.queryEcho.endDate, data.queryEcho.windowDays)} — ${data.queryEcho.endDate}`, 'muted'),
      chip(`区域 ${data.queryEcho.region} · 方式 ${data.queryEcho.mode} · 明细 ${data.queryEcho.windowDays} 天`, 'muted'),
      chip(`收货 ${count(quality.receivedCount)} 票 · 有效 ${count(quality.validCount)} 票 · 排除 ${count(quality.excludedCount)} 票 · 缺收货日期 ${count(quality.missingReceivedCount)} 票`, 'muted'),
    ]))
    if (quality.excludedCount) box.append(note(`有 ${count(quality.excludedCount)} 票被排除在时效之外；排除原因见明细列，不计入均值。`))
    if (quality.missingReceivedCount) box.append(note(`有 ${count(quality.missingReceivedCount)} 票没有收货日期；不补日、不计入均值。`))
    for (const warning of data.warnings || []) box.append(note(warning))
    box.append(provenance({
      definition: data.definition, queryEcho: data.queryEcho, quality, freshness: data.freshness, warnings: data.warnings,
    }, [
      `口径：${data.definition.startField} → ${data.definition.endField}，按${data.definition.weighting === 'shipment' ? '票' : data.definition.weighting}加权，单位${data.definition.unit}，以${data.definition.dateBasis}落日。`,
      `覆盖：仅观测到的已收货运单（${data.freshness?.coverage || 'observedOnly'}）；处理时间 ${data.freshness?.processedAt || '未知'}，运单来源 ${data.freshness?.shipmentSourceAt || '未知'}，收货来源 ${data.freshness?.deliverySourceAt || '未知'}。`,
    ], '口径、来源与新鲜度'))
    const summary = card('区域 × 方式汇总', '两个窗口均来自同一响应')
    summary.body.append(table(['区域', '方式', '30 天样本 / 平均', '60 天样本 / 平均'], data.summary.map(row => [
      row.region, row.mode === 'truck' ? '卡车' : row.mode === 'rail' ? '铁路' : '海运', statCell(row.days30), statCell(row.days60),
    ]), { empty: '该范围没有可汇总的时效组' }))
    box.append(summary.box)
    const chartRows = data.summary.filter(row => (data.queryEcho.region === 'all' || row.region === data.queryEcho.region) && (data.queryEcho.mode === 'all' || row.mode === data.queryEcho.mode))
    const chart = card(`平均时效（${data.queryEcho.windowDays} 天窗口）`, '无样本组保持“未知”，不画成 0')
    chart.body.append(bars(chartRows.map(row => {
      const stat = data.queryEcho.windowDays === 30 ? row.days30 : row.days60
      return { label: `${row.region} · ${row.mode}`, value: stat?.averageDays ?? null, display: stat?.averageDays === null || stat?.averageDays === undefined ? '无样本' : `${num(stat.averageDays, 2)} 天`, note: `样本 ${count(stat?.count)} 票` }
    }), { color: '#0ea5e9' }))
    box.append(chart.box)
    const detail = card('运单明细', `${count(data.total)} 票`)
    detail.body.append(table([
      '运单', '国家', '区域', '方式', '物流方式', '发货日', '收货日', '在途天数 / 排除原因',
    ], data.rows.map(row => {
      const shipment = el('div', 'inv-product')
      shipment.append(el('span', '', row.shipmentName || row.shipmentId))
      shipment.append(el('small', 'inv-hint', `${row.shipmentId}${row.deliveryCodes?.length ? ` · ${row.deliveryCodes.join(' / ')}` : ''}`))
      const days = row.transitDays === null || row.transitDays === undefined
        ? note(`排除：${row.exclusionReason || '原因未提供'}`, 'warn')
        : el('span', 'inv-num', `${count(row.transitDays)} 天`)
      return [shipment, text(row.country), row.region, text(row.mode), text(row.transportName), text(row.shippedDate), text(row.receivedDate), days]
    }), { empty: '该窗口没有已收货运单；不代表时效为零' }))
    detail.body.append(pager({ page: data.queryEcho.page, pageSize: data.queryEcho.pageSize, count: data.total, rows: data.rows.length }, change => {
      applied = { ...applied, page: change.page, pageSize: change.pageSize }
      draft = { ...draft, page: change.page, pageSize: change.pageSize }
      load()
    }, { sizes: PAGE_SIZES }))
    box.append(detail.box)
    box.append(el('p', 'inv-hint', '平均天数只在有样本时显示；被排除的运单保留在明细里，方便核对原因，不参与均值。'))
    main.replaceChildren(box)
  }

  return {
    enter() {
      active = true
      restore()
      load()
    },
    stop,
  }
}
