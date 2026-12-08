import { campaignDefaults, categories, metrics } from './advertising-contract.js'
import { currencies, presets, range } from './overview-query.js'
export function decodeAdvertising(search) {
  const p = new URLSearchParams(search), query = campaignDefaults()
  const enums = { preset: presets, displayCurrency: currencies, adType: ['all','SP','SB','SD'], campaignState: ['all','enabled','paused','archived'], targetingMode: ['all','manual','automatic'] }
  for (const [key, values] of Object.entries(enums)) if (values.includes(p.get(`ads.${key}`))) query[key] = p.get(`ads.${key}`)
  if (query.preset !== 'custom') Object.assign(query, range(query.preset, false))
  for (const key of ['startDate','endDate','campaignText','asinText','skuText']) if (p.has(`ads.${key}`)) query[key] = p.get(`ads.${key}`)
  for (const key of ['shopIds','siteIds','campaignIds','portfolioIds','ownerIds']) query[key] = [...new Set(p.getAll(`ads.${key}`).filter(Boolean))]
  query.comparisonEnabled = p.get('ads.comparisonEnabled') === '1'
  const page = Number(p.get('ads.page')); if (Number.isSafeInteger(page) && page > 0) query.page = page
  const size = Number(p.get('ads.pageSize')); if ([20,50,100].includes(size)) query.pageSize = size
  const field = p.get('ads.sortField'), direction = p.get('ads.sortDirection')
  if (['name','state','servingStatus',...metrics.map(([key])=>key)].includes(field) && ['asc','desc'].includes(direction)) query.sort = { field, direction }
  const category = categories.some(([key])=>key === p.get('ads.category')) ? p.get('ads.category') : 'all'
  const marketId = p.get('ads.marketId'), campaignId = p.get('ads.campaignId')
  const tab = p.get('ads.detailTab'), detailPage = Number(p.get('ads.detailPage')), detailSize = Number(p.get('ads.detailSize'))
  const view = { tab: ['adGroups','products','keywords','targets','searchTerms','placements','budget','terms'].includes(tab) ? tab : null, adGroupId: p.get('ads.detailGroup') || null, targetId: p.get('ads.detailTarget') || null, targetFamily: ['keyword','productTarget'].includes(p.get('ads.detailFamily')) ? p.get('ads.detailFamily') : null, page: Number.isSafeInteger(detailPage) && detailPage > 0 ? detailPage : 1, pageSize: [20,50,100].includes(detailSize) ? detailSize : 50, sort: { field: metrics.some(([key])=>key===p.get('ads.detailSort')) ? p.get('ads.detailSort') : 'cost', direction: p.get('ads.detailDirection')==='asc'?'asc':'desc' } }
  return { query, category, detail: marketId && campaignId ? { marketId, campaignId, name: '活动详情', view } : null }
}
export function encodeAdvertising(search, query, category, detail = null) {
  const p = new URLSearchParams(search)
  for (const key of [...p.keys()]) if (key.startsWith('ads.')) p.delete(key)
  for (const [key,value] of Object.entries(query)) {
    if (key === 'sort') { if (value) { p.set('ads.sortField',value.field); p.set('ads.sortDirection',value.direction) } }
    else if (Array.isArray(value)) value.forEach(id=>p.append(`ads.${key}`,id))
    else p.set(`ads.${key}`,typeof value === 'boolean' ? (value ? '1' : '0') : String(value))
  }
  p.set('ads.category', category)
  if (detail) { p.set('ads.marketId',detail.marketId); p.set('ads.campaignId',detail.campaignId); if(detail.view){const v=detail.view; if(v.tab)p.set('ads.detailTab',v.tab); if(v.adGroupId)p.set('ads.detailGroup',v.adGroupId); if(v.targetId)p.set('ads.detailTarget',v.targetId);if(v.targetFamily)p.set('ads.detailFamily',v.targetFamily); p.set('ads.detailPage',String(v.page||1));p.set('ads.detailSize',String(v.pageSize||50));if(v.sort){p.set('ads.detailSort',v.sort.field);p.set('ads.detailDirection',v.sort.direction)}} }
  return p.toString()
}
