import { metric } from './contract.js'
import { currencies, range } from './overview-query.js'
import { advertisingChart } from './charts.js'
import { metrics, categories, subsets, subsetFields, campaignDefaults, campaignIssue, parseCampaignOptions, parseCampaignList, parseCampaignDetail, detailPath, subsetParams } from './advertising-contract.js'
import { campaignScope, parseCategorySummaries, parseBudgetUsage, reportFields } from './advertising-contract.js'
import { decodeAdvertising, encodeAdvertising } from './advertising-query.js'
import { createTermPanel } from './advertising-terms.js'
const el = (tag, cls = '', text) => { const e = document.createElement(tag); e.className = cls; if (text !== undefined) e.textContent = text; return e }
const button = (text, action, cls = 'btn') => { const b = el('button', cls, text); b.type = 'button'; b.addEventListener('click', action); return b }
const format = (value, key) => value === null ? '未知' : ['ctr','cvr','acos','costShare','clicksShare','ordersShare'].includes(key) ? `${(Number(value) * 100).toFixed(2)}%` : new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(Number(value))
function stateText(value) { return value ? `${value.stateCode || '未知'} · ${value.deliveryStatus || '投放状态未知'} · ${value.observedAt || '时间未知'} · ${value.source || '来源未知'}${value.overriddenByParent ? ` · 由上级${value.parentStateCode}覆盖（${value.parentObservedAt || '时间未知'}）` : ''}` : '未知' }
function table(headers, rows) { const wrap = el('div', 'scroll ads-ledger'), t = el('table', 'metrics-table'), head = el('thead'), tr = el('tr'); headers.forEach(h => tr.append(el('th', '', h))); head.append(tr); const body = el('tbody'); rows.forEach(row => { const tr = el('tr'); row.forEach(value => { const td = el('td'); if (value instanceof Node) td.append(value); else td.textContent = value ?? '未知'; tr.append(td) }); body.append(tr) }); t.append(head, body); wrap.append(t); return wrap }
function provenance(data) { const d = el('details', 'source-details'); d.append(el('summary', '', '来源、覆盖与换汇详情'), el('pre', 'query-echo', JSON.stringify({ source: data.source, asOf: data.asOf, completeness: data.completeness, unavailableReason: data.unavailableReason, coverage: data.coverage, warnings: data.warnings, conversion: data.conversion, comparison: data.comparison, comparisonCohort: data.comparisonCohort, queryEcho: data.queryEcho }, null, 2))); return d }
export function createAdvertising(main, read) {
  let applied = campaignDefaults(), draft = structuredClone(applied), options = null, optionError = '', data = null, error = '', category = 'all', active = false, request = null, revision = 0, dialog = null, detailRequest = null, detailRevision = 0
  let termPanel = null
  let summary = null, summaryError = '', summaryRequest = null, summaryRevision = 0, summaryScope = '', detailIdentity = null
  function saveUrl(replace = false) { if (typeof location === 'undefined') return; const url = `${location.pathname}?${encodeAdvertising(location.search, applied, category, detailIdentity)}#campaigns`; history[replace ? 'replaceState' : 'pushState'](null, '', url) }
  async function loadSummary(force = false) {
    const scope = campaignScope(applied), key = JSON.stringify(scope)
    if (!force && key === summaryScope) return
    summaryScope = key; summary = null; summaryError = ''; const id = ++summaryRevision; summaryRequest?.abort(); summaryRequest = new AbortController()
    try { const raw = await read('/api/ads/categories/query', scope, summaryRequest.signal); if (id !== summaryRevision || !active) return; summary = parseCategorySummaries(raw, scope); render() }
    catch (e) { if (id !== summaryRevision || e.name === 'AbortError') return; summaryError = e.message; render() }
  }
  const note = text => el('div', 'state warn', text)
  function stop() { active = false; request?.abort(); revision++; summaryRequest?.abort(); summaryRevision++; summaryScope = ''; closeDetail(false) }
  function closeDetail(updateUrl = true) { termPanel?.stop(); termPanel = null; detailRequest?.abort(); detailRevision++; if (dialog) { const old = dialog; dialog = null; old.close(); old.remove() } detailIdentity = null; if (updateUrl && active) saveUrl(true) }
  async function load() {
    const issue = campaignIssue(applied); if (issue) { error = issue; render(); return }
    const id = ++revision; request?.abort(); request = new AbortController(); data = null; error = ''; saveUrl(true); loadSummary(); render()
    const q = structuredClone(applied); if (category !== 'all') q.category = category
    try { const raw = await read(category === 'all' ? '/api/ads/campaigns/query' : `/api/ads/categories/${category}/campaigns/query`, q, request.signal); if (id !== revision || !active) return; data = parseCampaignList(raw, q); render() }
    catch (e) { if (id !== revision || e.name === 'AbortError') return; error = e.message; render() }
  }
  function totals(lines) { return table(['币种', ...metrics.map(([,label]) => label)], (lines || []).map(line => [line.currency || '未知', ...metrics.map(([key]) => format(metric(line.metrics, key), key))])) }
  function filterForm() {
    const form = el('form', 'filters'), controls = new Map(), message = el('span', 'hint')
    function field(key, label, values = null, multiple = false) {
      const control = el(values ? 'select' : 'input'); controls.set(key, control)
      if (values) { control.multiple = multiple; if (multiple) control.size = 3; for (const [value, label] of values) { const o = el('option', '', label); o.value = value; control.append(o) } }
      if (key.endsWith('Date')) control.type = 'date'
      if (key === 'comparisonEnabled') control.type = 'checkbox'
      const value = draft[key]
      if (multiple) for (const id of value) if (![...control.options].some(o => o.value === id)) { const o = el('option', '', `${id}（选项未返回）`); o.value = id; control.append(o) }
      if (multiple) { for (const o of control.options) o.selected = value.includes(o.value) }
      else if (key === 'comparisonEnabled') control.checked = value
      else control.value = value
      control.addEventListener('change', () => { draft[key] = multiple ? [...control.selectedOptions].map(o => o.value) : key === 'comparisonEnabled' ? control.checked : control.value; if (key.endsWith('Date')) { draft.preset = 'custom'; controls.get('preset').value = 'custom' } if (key === 'preset' && draft.preset !== 'custom') { Object.assign(draft, range(draft.preset, false)); controls.get('startDate').value = draft.startDate; controls.get('endDate').value = draft.endDate } message.textContent = '筛选尚未应用' })
      const labelNode = el('label', 'field'); labelNode.append(el('span', '', label), control); form.append(labelNode); return control
    }
    field('preset','时间',[['last7','近7天'],['last14','近14天'],['last30','近30天'],['last60','近60天'],['monthToDate','本月至今'],['lastMonth','上月'],['custom','自定义']]); field('startDate','起始'); field('endDate','结束')
    field('adType','类型',[['all','全部'],['SP','SP'],['SB','SB'],['SD','SD']]); field('campaignState','活动状态',[['all','全部'],['enabled','启用'],['paused','暂停'],['archived','归档']]); field('targetingMode','投放方式',[['all','全部'],['manual','手动'],['automatic','自动']])
    const cur = field('displayCurrency','币种',currencies.map(c => [c,c === 'original' ? '来源原币' : c])); cur.disabled = options?.conversion?.state !== 'available'; for (const o of cur.options) o.disabled = o.value !== 'original' && (options?.conversion?.state !== 'available' || (options.conversion.currencies.length > 0 && !options.conversion.currencies.includes(o.value)))
    for (const [key, source, label] of [['shopIds','shops','店铺'],['siteIds','sites','站点'],['portfolioIds','portfolios','广告组合'],['ownerIds','owners','负责人'],['campaignIds','campaigns','指定活动']]) { const set = options?.[source], control = field(key,`${label}（多选；不选为全部）`,(set?.options || []).map(o => [o.id,o.label]),true); control.disabled = set?.state !== 'available'; if (set?.unavailableReason) form.append(note(set.unavailableReason)) }
    field('campaignText','活动文本'); field('asinText','ASIN'); field('skuText','SKU'); field('comparisonEnabled','前期比较')
    const apply = el('button','btn primary','应用查询'); apply.type = 'submit'; form.append(apply, button('放弃改动', () => { draft = structuredClone(applied); render() }), button('重置草稿', () => { draft = campaignDefaults(); render() }), message)
    form.addEventListener('submit', e => { e.preventDefault(); const issue = campaignIssue(draft); if (issue) { message.textContent = issue; return } applied = { ...structuredClone(draft), page: 1 }; saveUrl(); load() }); form.addEventListener('keydown', e => { if (e.ctrlKey && e.key === 'Enter') { e.preventDefault(); form.requestSubmit() } })
    return form
  }
  function pager(result, query, change) { const bar = el('div','pager'), prev = button('上一页', () => change({ ...query, page: query.page - 1 })), next = button('下一页', () => change({ ...query, page: query.page + 1 })); prev.disabled = query.page <= 1; next.disabled = result.count === null ? result.rows.length < query.pageSize : query.page * query.pageSize >= result.count; const size = el('select'); for (const n of [20,50,100]) { const o = el('option','',`${n}条/页`); o.value = n; size.append(o) } size.value = query.pageSize; size.addEventListener('change', () => change({ ...query, page: 1, pageSize: Number(size.value) })); bar.append(prev, el('span','hint',`第${query.page}页 · 全范围${result.count === null ? '数量未知' : result.count + '条'}`), next, size); return bar }
  function render() {
    if (!active) return
    main.replaceChildren(filterForm())
    if (optionError) main.append(note(optionError), button('重试广告选项', loadOptions))
    const tabs = el('div','seg'); for (const [key,label] of categories) { const b = button(label, () => { category = key; applied.page = 1; saveUrl(); load() }); b.setAttribute('aria-pressed', String(category === key)); tabs.append(b) } main.append(tabs)
    const summaryBox = el('section', 'category-cards')
    if (summaryError) summaryBox.append(note(summaryError), button('重试分类汇总', () => loadSummary(true)))
    else if (!summary) summaryBox.append(el('p', 'hint', '正在读取全范围分类汇总…'))
    else {
      for (const [key, label] of categories.slice(1)) { const row = summary.rows.find(row => row.category === key), card = el('section', 'card category-card'); card.append(button(label, () => { category = key; applied.page = 1; saveUrl(); load() }), el('p', 'hint', row ? `活动 ${row.campaignCount === null ? '未知' : row.campaignCount}` : '来源未返回此分类')); if (row) card.append(totals(row.totals)); summaryBox.append(card) }
      summaryBox.append(provenance(summary))
    }
    main.append(summaryBox, note('词分析、模拟、翻译与JEV从活动详情进入。模拟不修改广告；翻译/JEV仅显式确认后执行。当前未完成真实接口及功能等价验收，不切换旧页。'))
    if (error) { main.append(note(error), button('重试列表', load)); return }
    if (!data) { main.append(el('div','state','正在读取活动…')); return }
    if (data.completeness !== 'complete') main.append(note(`${data.completeness === 'partial' ? '部分覆盖；不表示所有站点/日期完整' : '来源不可用'}${data.unavailableReason ? ' · ' + data.unavailableReason : ''}`))
    main.append(provenance(data), totals(data.totals))
    if (!data.rows.length) main.append(note('当前范围无活动行；不代表指标为零。'))
    const sort = el('select'); for (const [key,label] of [['name','名称'],['state','状态'],['servingStatus','投放状态'],...metrics]) for (const direction of ['desc','asc']) { const o = el('option','',`${label} ${direction === 'desc' ? '降序' : '升序'}`); o.value = `${key}:${direction}`; sort.append(o) } sort.value = applied.sort ? `${applied.sort.field}:${applied.sort.direction}` : 'cost:desc'; sort.addEventListener('change', () => { const [field,direction] = sort.value.split(':'); applied.sort = { field,direction }; applied.page = 1; saveUrl(); load() }); main.append(sort)
    main.append(table(['活动 / 身份','类型 / 投放分类','店铺 / 站点','组合 / 元数据日期','状态与来源','预算利用率',...metrics.map(([,label]) => label)], data.rows.map(row => {
      const i = row.identity, name = button(i.name, () => openDetail(i), 'text-link'), identity = el('div','campaign-identity'); identity.append(name,el('small','hint',`${i.marketId} / ${i.campaignId} · ${i.currency}`))
      return [identity,`${i.adType} / ${i.targetingMode} / ${i.targetingCategory}`,`${i.shopName || i.shopId || '未知'} / ${i.siteName || i.siteId || '未知'}`,`${i.portfolioName || i.portfolioId || '未知'} / ${i.metadataDate || '未知'}`,stateText(i.status), row.usage ? `${row.usage.current.state} · ${format(row.usage.current.ratio,'acos')} · 配对${row.usage.current.pairedDays}/${row.usage.current.expectedDays}天` : '未提供',...metrics.map(([key]) => { const value = el('div','metric-cell',format(metric(row.metrics,key),key)), c = row.comparison?.[key]; if (c) value.append(el('small','hint',`前期 ${format(c.previous,key)} · Δ ${format(c.absoluteChange,key)} · ${format(c.relativeChange,'ctr')} · ${c.baselineState}`)); return value })]
    })),pager(data,applied,q => { applied = q; saveUrl(); load() }))
  }
  async function loadOptions() { try { options = parseCampaignOptions(await read('/api/ads/options')); optionError = '' } catch(e) { optionError = e.message } render() }
  function openDetail(identity, restored = false) {
    closeDetail(false); detailIdentity = identity; if (!restored) saveUrl(); const opener = document.activeElement, address = { marketId: identity.marketId, campaignId: identity.campaignId, startDate: applied.startDate, endDate: applied.endDate, displayCurrency: applied.displayCurrency }
    dialog = el('dialog','detail-drawer'); const current = dialog, head = el('div','card-head'), body = el('div','drawer-body'); head.append(el('h2','',identity.name),button('关闭',()=>closeDetail())); current.append(head,body); document.body.append(current); current.addEventListener('close', () => { if (dialog === current) { termPanel?.stop(); termPanel = null; dialog = null; detailRequest?.abort(); detailRevision++; detailIdentity = null; if (active) saveUrl(true) } current.remove(); opener?.focus({ preventScroll: true }) }); current.showModal()
    current.addEventListener('click',e => { if (e.target === current) closeDetail() })
    let request = { address, adGroupId: identity.view?.adGroupId || null, targetId: identity.view?.targetId || null, targetFamily: identity.view?.targetFamily || null, sort: identity.view?.sort || { field:'cost',direction:'desc' }, page:identity.view?.page || 1,pageSize:identity.view?.pageSize || 50 }, selected = identity.view?.tab || null
    function remember(tab) { selected = tab; detailIdentity = { ...identity, view: {tab,adGroupId:request.adGroupId,targetId:request.targetId,targetFamily:request.targetFamily,page:request.page,pageSize:request.pageSize,sort:request.sort} }; saveUrl(true) }
    function terms() { termPanel?.stop(); detailRequest?.abort(); detailRevision++; remember('terms'); termPanel = createTermPanel(content,read,address) }
    async function detail() {
      const id = ++detailRevision; detailRequest?.abort(); detailRequest = new AbortController(); body.replaceChildren(el('p','hint','正在读取活动详情…'))
      try { const query = new URLSearchParams({startDate:address.startDate,endDate:address.endDate,displayCurrency:address.displayCurrency}); const raw = parseCampaignDetail(await read(`${detailPath(address)}?${query}`,null,detailRequest.signal),address); if (id !== detailRevision || dialog !== current) return; body.replaceChildren(provenance(raw)); if (!raw.item) { body.append(note('活动详情不可用')); return } body.append(el('p','subtitle',stateText(raw.item.identity.status))); for (const series of raw.item.overview?.trend || []) body.append(el('h3','',series.currency || '未知币种'),advertisingChart(series,address.startDate,address.endDate,series.currency)); if (raw.item.overview) body.append(totals(raw.item.overview.totals)); const tabs = el('div','seg'); subsets.forEach(([key,label]) => tabs.append(button(label, () => { selected = key; request.page = 1; subset() }))); tabs.append(button('预算日证据', budget),button('词分析 / 模拟 / 翻译 / JEV', terms)); body.append(tabs,content); if(selected==='budget')budget();else if(selected==='terms')terms();else if(selected)subset();else content.replaceChildren(note('请选择详情子表；不会自动加载所有子表。')) }
      catch(e) { if (id !== detailRevision || e.name === 'AbortError') return; body.replaceChildren(note(e.message),button('重试详情',detail)) }
    }
    const content = el('section','detail-subset')
    async function budget() {
      termPanel?.stop(); termPanel = null; remember('budget')
      const id = ++detailRevision; detailRequest?.abort(); detailRequest = new AbortController(); content.replaceChildren(el('p', 'hint', '正在读取预算日证据…'))
      const query = { ...address, comparison: applied.comparisonEnabled }
      try {
        const params = new URLSearchParams({ startDate: address.startDate, endDate: address.endDate, displayCurrency: address.displayCurrency, comparison: String(query.comparison) })
        const raw = parseBudgetUsage(await read(`${detailPath(address, 'budget-usage')}?${params}`, null, detailRequest.signal), query)
        if (id !== detailRevision || dialog !== current) return
        content.replaceChildren(provenance(raw), note('期间利用率使用后端配对日期汇总；每日预算不向前填充，最后已知日预算不参与利用率计算。'))
        if (!raw.item) { content.append(note(raw.unavailableReason || '预算证据不可用')); return }
        const item = raw.item
        content.append(el('p', 'hint', `实际币种 ${item.currency || '未知'} · 来源币种 ${item.inputCurrency || '未转换/未提供'} · ${item.timezone}`), el('p', 'hint', `最后已知日预算 ${format(item.lastKnownDailyBudget.value, 'dailyBudget')} · ${item.lastKnownDailyBudget.state} · ${item.lastKnownDailyBudget.asOfDate || '日期未知'}`))
        for (const [label, period] of [['本期', item.current], ['前期', item.previous]]) {
          if (!period) continue
          content.append(el('h3', '', `${label} ${period.period.start} — ${period.period.end}`), el('p', 'hint', `配对 ${period.pairedDays}/${period.expectedDays} 天 · 花费 ${format(period.sumCost.value, 'cost')} · 预算 ${format(period.sumBudget.value, 'dailyBudget')} · 利用率 ${format(period.usage.value, 'acos')} (${period.usage.state})`))
          for (const [key, title] of [['missingCostDates','缺花费'],['missingBudgetDates','缺预算'],['zeroBudgetDates','零预算'],['invalidDates','无效日期']]) if (period[key].length) content.append(note(`${title}：${period[key].join('、')}`))
          content.append(table(['日期','花费','当日预算','预算来源日期','利用率','状态'], period.days.map(day => [day.date, format(day.cost.value,'cost'),format(day.budget.value,'dailyBudget'),day.budgetSourceDate || '未知',format(day.usage.value,'acos'),day.usage.state])))
        }
        if (item.periodUsageComparison) content.append(el('p', 'hint', `期间利用率比较：前期 ${format(item.periodUsageComparison.previous,'acos')} · Δ ${format(item.periodUsageComparison.absoluteChange,'acos')} · 相对 ${format(item.periodUsageComparison.relativeChange,'acos')} · ${item.periodUsageComparison.baselineState}`))
      } catch(e) { if (id !== detailRevision || e.name === 'AbortError') return; content.replaceChildren(note(e.message), button('重试预算证据', budget)) }
    }
    async function subset() {
      termPanel?.stop(); termPanel = null; remember(selected)
      const id = ++detailRevision; detailRequest?.abort(); detailRequest = new AbortController(); content.replaceChildren(el('p','hint','正在读取子表…')); const q = structuredClone(request), key = selected
      try { const raw = parseCampaignList(await read(`${detailPath(address,key)}?${subsetParams(q)}`,null,detailRequest.signal),q,key); if (id !== detailRevision || dialog !== current) return
        const fields = raw.queryEcho?.report === key ? reportFields[key] : subsetFields[key]
        const filters = el('form','filters'); for (const [key,label] of [['adGroupId','广告组ID'],['targetId','投放ID']]) { const input = el('input'); input.placeholder = label; input.value = request[key] || ''; input.addEventListener('input',() => { request[key] = input.value.trim() || null }); filters.append(input) } const apply = el('button','btn','按精确ID筛选'); apply.type = 'submit'; filters.append(apply); filters.addEventListener('submit',e => { e.preventDefault(); request.page = 1; subset() })
        const sort = el('select'); for (const [field,label] of metrics) for (const direction of ['desc','asc']) { const o = el('option','',`${label} ${direction}`); o.value = `${field}:${direction}`; sort.append(o) } sort.value = `${request.sort.field}:${request.sort.direction}`; sort.addEventListener('change',() => { const [field,direction] = sort.value.split(':'); request.sort = {field,direction}; request.page = 1; subset() }); filters.append(sort)
        const family = el('select'); for(const [value,label] of [['','不限来源族'],['keyword','关键词'],['productTarget','商品投放']]){const o=el('option','',label);o.value=value;family.append(o)}family.value=request.targetFamily||'';family.addEventListener('change',()=>{request.targetFamily=family.value||null});filters.append(family)
        content.replaceChildren(filters,provenance(raw),totals(raw.totals),table([...fields.map(([,label])=>label),...metrics.map(([,label])=>label)],raw.rows.map(row=>[...fields.map(([field])=> typeof row[field] === 'object' && row[field] !== null ? JSON.stringify(row[field]) : row[field] ?? '未知'),...metrics.map(([field])=>format(metric(row.metrics,field),field))])),pager(raw,q,next=>{ request = next; subset() })); if (!raw.rows.length) content.append(note('当前子表无记录；未知不补零。'))
      } catch(e) { if (id !== detailRevision || e.name === 'AbortError') return; content.replaceChildren(note(e.message),button('重试子表',subset)) }
    }
    detail()
  }
  return { enter() { active = true; const restored = decodeAdvertising(typeof location === 'undefined' ? '' : location.search); applied = restored.query; draft = structuredClone(applied); category = restored.category; detailIdentity = restored.detail; render(); if (!options) loadOptions(); load(); if (restored.detail && !campaignIssue(applied)) openDetail(restored.detail, true) }, stop }
}
