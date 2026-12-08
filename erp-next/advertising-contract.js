import { metric } from './contract.js'
import { defaults, validate, today } from './overview-query.js'
export const metrics = [['dailyBudget','日预算'],['cost','花费'],['impressions','曝光'],['clicks','点击'],['adOrders','广告订单'],['adSales','广告销售'],['ctr','CTR'],['cvr','CVR'],['acos','ACOS'],['cpc','CPC'],['cpa','CPA'],['roiOrRoas','ROAS'],['costShare','花费占比'],['clicksShare','点击占比'],['ordersShare','订单占比']]
export const categories = [['all','全部活动'],['automatic','自动'],['broad','广泛'],['phrase','词组'],['exact','精准'],['mixed','混合'],['unclassified','未分类']]
export const subsets = [['adGroups','广告组'],['products','广告商品'],['keywords','关键词'],['targets','投放'],['searchTerms','搜索词'],['placements','广告位']]
export const subsetFields = {
  adGroups: [['adGroupId','广告组ID'],['name','名称'],['state','状态']],
  products: [['productAdId','广告商品ID'],['asin','ASIN'],['sku','SKU'],['adGroupId','广告组ID'],['adGroupName','广告组'],['productState','商品状态'],['adGroupState','广告组状态']],
  keywords: [['keywordId','关键词ID'],['keywordText','关键词'],['matchType','匹配'],['adGroupId','广告组ID'],['adGroupName','广告组'],['origin','来源'],['state','状态']],
  targets: [['targetId','投放ID'],['targetExpression','投放表达式'],['targetType','类型'],['adGroupId','广告组ID'],['adGroupName','广告组'],['origin','来源'],['state','状态']],
  searchTerms: [['searchTerm','搜索词'],['sourceFamily','来源族'],['targetId','投放ID'],['targetText','投放文本'],['adGroupId','广告组ID'],['adGroupName','广告组'],['origin','来源']],
  placements: [['placementName','广告位']],
}
export const reportFields = {adGroups:[['adGroupId','广告组ID'],['name','名称'],['delivery','投放证据']],targets:[['targetId','投放ID'],['text','投放文本'],['targetFamily','来源族'],['matchKind','匹配分类'],['matchType','匹配类型'],['matchLabel','来源匹配名'],['adGroupId','广告组ID'],['adGroupName','广告组'],['bid','历史竞价'],['delivery','投放证据']],searchTerms:[['rowKind','明细/合并'],['searchTerm','原词'],['displayQuery','合并展示词'],['sourceFamily','来源族'],['targetId','投放ID'],['targetText','投放文本'],['matchKind','匹配分类'],['matchLabel','来源匹配名'],['adGroupId','广告组ID'],['adGroupName','广告组'],['metadataDate','元数据日期'],['spellings','原始拼写证据'],['groups','广告组证据'],['targets','投放证据']],placements:[['placement','广告位'],['bidAdjustment','来源加价比例']]}
export function campaignDefaults() {
  const q = defaults()
  return { displayCurrency: q.displayCurrency, adType: 'all', campaignState: 'all', targetingMode: 'all', preset: q.preset, startDate: q.startDate, endDate: q.endDate, shopIds: [], siteIds: [], campaignText: '', campaignIds: [], portfolioIds: [], ownerIds: [], asinText: '', skuText: '', comparisonEnabled: false, sort: { field: 'cost', direction: 'desc' }, page: 1, pageSize: 50 }
}
export function campaignIssue(q) { return validate({ ...q, includeToday: q.endDate === today() }) }
const obj = (v, label) => { if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error(`${label}不是对象`); return v }
const arr = (v, label) => { if (!Array.isArray(v)) throw new Error(`${label}不是列表`); return v }
const str = (v, label) => { if (typeof v !== 'string') throw new Error(`${label}缺失`); return v }
function checkMetrics(v) { obj(v, '指标'); for (const key of Object.keys(v)) metric(v, key) }
function echo(actual, expected) {
  obj(actual, 'queryEcho')
  for (const [key, value] of Object.entries(expected)) if (JSON.stringify(actual[key]) !== JSON.stringify(value)) throw new Error(`queryEcho.${key}与请求不一致`)
}
function envelope(raw, query) {
  obj(raw, '响应'); echo(raw.queryEcho, query)
  if (!['complete','partial','unavailable'].includes(raw.completeness)) throw new Error('完整性状态未知')
  return raw
}
function checkTotals(raw, requested, currencies = []) {
  if (raw.totals != null) for (const line of arr(raw.totals, 'totals')) { checkMetrics(line.metrics); currencies.push(line.currency) }
  if (raw.conversion && raw.conversion.applied !== 'original' && (raw.conversion.applied !== requested || currencies.some(cur => cur !== requested))) throw new Error('广告响应币种与请求不一致')
}
export function parseCampaignOptions(raw) {
  obj(raw, '广告选项')
  for (const key of ['shops','sites','portfolios','owners','campaigns']) { const set = obj(raw[key], key); if (!['available','empty','unavailable'].includes(set.state)) throw new Error(`${key}状态未知`); if (set.state === 'available') for (const option of arr(set.options, key)) { str(option.id, '选项ID'); str(option.label, '选项名称') } }
  return raw
}
export function parseCampaignList(raw, query, subset = null) {
  const workflow = subset && ['adGroups','targets','searchTerms','placements'].includes(subset) && raw.queryEcho?.report === subset
  if (workflow) { const expected = {marketId:query.address.marketId,campaignId:query.address.campaignId,startDate:query.address.startDate,endDate:query.address.endDate,report:subset,page:query.page,pageSize:query.pageSize}; envelope(raw,expected) } else envelope(raw, query)
  arr(raw.rows, 'rows')
  if (!Number.isInteger(raw.page) || raw.page < 1 || !Number.isInteger(raw.pageSize) || raw.pageSize < 1 || (raw.count !== null && (!Number.isInteger(raw.count) || raw.count < 0))) throw new Error('分页响应无效')
  if (raw.page !== query.page || raw.pageSize !== query.pageSize) throw new Error('分页与请求不一致')
  const currencies = []
  for (const row of raw.rows) {
    obj(row, '行'); checkMetrics(row.metrics)
    if (!subset) { const id = obj(row.identity, '活动身份'); for (const key of ['marketId','campaignId','name','currency']) str(id[key], key); obj(id.status, '活动状态'); currencies.push(id.currency) }
    else if (workflow) { str(row.rowId, '报告行身份') }
    else for (const [key] of subsetFields[subset]) { if (row[key] === undefined) throw new Error(`详情字段${key}缺失`) }
  }
  checkTotals(raw, subset ? query.address.displayCurrency : query.displayCurrency, currencies); return raw
}
export function parseCampaignDetail(raw, address) {
  envelope(raw, address)
  if (raw.item === null) return raw
  const identity = obj(obj(raw.item, '详情').identity, '详情身份')
  if (identity.marketId !== address.marketId || identity.campaignId !== address.campaignId) throw new Error('详情活动身份与请求不一致')
  str(identity.name, '活动名称')
  if (raw.item.overview) {
    checkTotals({ ...raw.item.overview, conversion: raw.conversion }, address.displayCurrency)
    for (const series of arr(raw.item.overview.trend, '趋势')) for (const point of arr(series.points, '每日趋势')) { str(point.date, '日期'); checkMetrics(point.metrics) }
  }
  return raw
}
export function detailPath(address, subset = '') {
  return `/api/ads/campaigns/${encodeURIComponent(address.marketId)}/${encodeURIComponent(address.campaignId)}${subset ? '/' + subset : ''}`
}
export function subsetParams(request) {
  const q = { startDate: request.address.startDate, endDate: request.address.endDate, displayCurrency: request.address.displayCurrency, page: request.page, pageSize: request.pageSize }
  if (request.adGroupId) q.adGroupId = request.adGroupId
  if (request.targetFamily) q.targetFamily = request.targetFamily
  if (request.aggregate) q.aggregate = true
  if (request.targetId) q.targetId = request.targetId
  if (request.sort) { q.sortField = request.sort.field; q.sortDirection = request.sort.direction }
  return new URLSearchParams(q).toString()
}
export function campaignScope(query) { const { sort, page, pageSize, ...scope } = query; return scope }
export function parseCategorySummaries(raw, query) {
  envelope(raw, query)
  for (const row of arr(raw.rows, '分类汇总')) {
    if (!categories.slice(1).some(([key]) => key === row.category)) throw new Error('分类汇总类型未知')
    if (row.campaignCount !== null && (!Number.isInteger(row.campaignCount) || row.campaignCount < 0)) throw new Error('分类活动数量无效')
    checkTotals({ totals: arr(row.totals, '分类金额'), conversion: raw.conversion }, query.displayCurrency)
  }
  return raw
}
export function parseBudgetUsage(raw, query) {
  envelope(raw, query)
  if (raw.item === null) return raw
  const item = obj(raw.item, '预算证据')
  if (item.marketId !== query.marketId || item.campaignId !== query.campaignId) throw new Error('预算证据活动身份不一致')
  if (item.timezone !== 'Asia/Shanghai') throw new Error('预算证据时区不一致')
  const usage = value => { obj(value, '利用率'); str(value.state, '利用率状态'); if (value.value !== null && (typeof value.value !== 'string' || !/^-?\d+(\.\d+)?$/.test(value.value))) throw new Error('利用率格式无效') }
  for (const period of [item.current, item.previous].filter(v => v !== null)) {
    obj(period, '预算期间'); obj(period.period, '日期期间'); str(period.period.start, '起始日'); str(period.period.end, '结束日')
    for (const key of ['pairedDays','expectedDays']) if (!Number.isInteger(period[key]) || period[key] < 0) throw new Error('预算天数无效')
    for (const key of ['missingCostDates','missingBudgetDates','zeroBudgetDates','invalidDates']) arr(period[key], key).forEach(date => str(date, key))
    checkMetrics({ sumCost: period.sumCost, sumBudget: period.sumBudget }); usage(period.usage)
    for (const day of arr(period.days, '预算每日证据')) { str(day.date, '预算日期'); checkMetrics({ cost: day.cost, budget: day.budget }); usage(day.usage) }
  }
  checkMetrics({ lastKnownDailyBudget: item.lastKnownDailyBudget })
  checkTotals({ conversion: raw.conversion }, query.displayCurrency, [item.currency])
  return raw
}
