import assert from 'node:assert/strict'
import { campaignDefaults, parseCampaignList, parseCampaignDetail, subsetParams } from './advertising-contract.js'
import { adChartData } from './charts.js'
import { createAdvertising } from './advertising.js'
import { decodeAdvertising, encodeAdvertising } from './advertising-query.js'
import { campaignScope, parseCategorySummaries, parseBudgetUsage } from './advertising-contract.js'
const zero = { state:'zero', value:'0' }, known = { state:'present',value:'12.5' }
const query = campaignDefaults(), identity = { marketId:'49',campaignId:'c1',name:'合成活动',currency:'CNY',status:{stateCode:'enabled'},adType:'SP',targetingMode:'manual',targetingCategory:'exact' }
const list = q => ({ source:'advertising',completeness:'complete',queryEcho:structuredClone(q),rows:[{identity,metrics:{cost:zero}}],page:q.page,pageSize:q.pageSize,count:1,totals:[{currency:'CNY',metrics:{cost:zero}}],conversion:{applied:'CNY'} })
assert.equal(parseCampaignList(list(query),query).rows[0].metrics.cost.value,'0')
assert.throws(()=>parseCampaignList({...list(query),queryEcho:{...query,siteIds:['wrong']}},query),/queryEcho/)
assert.throws(()=>parseCampaignList({...list(query),page:2},query),/分页/)
assert.throws(()=>parseCampaignList({...list(query),conversion:{applied:'USD'}},query),/币种/)
const address = {marketId:'49',campaignId:'c1',startDate:query.startDate,endDate:query.endDate,displayCurrency:'CNY'}
assert.throws(()=>parseCampaignDetail({completeness:'complete',queryEcho:address,item:{identity:{...identity,campaignId:'wrong'}}},address),/身份/)
const sub = { address,adGroupId:null,targetId:null,targetFamily:null,sort:{field:'cost',direction:'desc'},page:1,pageSize:50 }
assert.ok(!subsetParams(sub).includes('null'))
assert.ok(subsetParams({...sub,adGroupId:'g/1'}).includes('adGroupId=g%2F1'))
const points = adChartData({points:[{date:'2026-03-01',metrics:{cost:zero,adSales:known}},{date:'2026-03-03',metrics:{cost:known}}]},'2026-03-01','2026-03-03')
assert.equal(points[0].cost,'0'); assert.equal(points[1].cost,null); assert.equal(points[2].acos,null)
const encoded = encodeAdvertising('cur=EUR', {...query, shopIds:['a,b','二'], campaignText:'a&b'}, 'exact', identity)
assert.equal(new URLSearchParams(encoded).get('cur'),'EUR')
assert.deepEqual(decodeAdvertising(encoded).query.shopIds,['a,b','二'])
assert.equal(decodeAdvertising(encoded).detail.campaignId,'c1')
assert.equal(decodeAdvertising(encoded).query.campaignText,'a&b')
const scope = campaignScope(query)
const summary = q => ({ completeness:'complete',queryEcho:q,rows:[{category:'exact',campaignCount:1,totals:[{currency:'CNY',metrics:{cost:zero}}]}],conversion:{applied:'CNY'} })
assert.equal(parseCategorySummaries(summary(scope),scope).rows[0].campaignCount,1)
const period = {period:{start:query.startDate,end:query.endDate},expectedDays:30,pairedDays:0,missingCostDates:[],missingBudgetDates:[query.startDate],zeroBudgetDates:[],invalidDates:[],sumCost:zero,sumBudget:{state:'unknown',value:null},usage:{state:'noPairedDays',value:null},days:[{date:query.startDate,cost:zero,budget:{state:'unknown',value:null},budgetSourceDate:null,usage:{state:'missingBudget',value:null}}]}
const budgetQuery = {...address,comparison:false}
const budgetResponse = {completeness:'partial',queryEcho:budgetQuery,item:{marketId:'49',campaignId:'c1',currency:'CNY',inputCurrency:null,timezone:'Asia/Shanghai',current:period,previous:null,periodUsageComparison:null,lastKnownDailyBudget:{...zero,asOfDate:query.startDate}},conversion:{applied:'CNY'}}
assert.equal(parseBudgetUsage(budgetResponse,budgetQuery).item.current.days[0].budget.value,null)
assert.throws(()=>parseBudgetUsage({...budgetResponse,item:{...budgetResponse.item,campaignId:'other'}},budgetQuery),/身份/)
class HostNode {
  constructor(tag) { this.tagName = tag; this.children = []; this.listeners = {}; this.style = {}; this.attributes = {}; this.value = ''; this.textContent = '' }
  append(...items) { this.children.push(...items) }
  replaceChildren(...items) { this.children = items }
  addEventListener(name, callback) { (this.listeners[name] ||= []).push(callback) }
  setAttribute(name,value) { this.attributes[name] = value }
  get options() { return this.children }
  get selectedOptions() { return this.options.filter(o=>o.selected) }
  remove() { this.removed = true }
  showModal() { this.open = true }
  close() { this.open = false; this.emit('close') }
  focus() {}
  emit(name) { for (const callback of this.listeners[name] || []) callback({target:this,preventDefault(){}}) }
}
const oldDocument = globalThis.document, oldNode = globalThis.Node
const oldLocation = globalThis.location, oldHistory = globalThis.history
globalThis.location = { pathname:'/',search:'?cur=EUR',hash:'#campaigns' }
const setUrl = (_, __, url) => { const parsed = new URL(url, 'http://localhost'); Object.assign(globalThis.location, {pathname:parsed.pathname,search:parsed.search,hash:parsed.hash}) }
globalThis.history = {pushState:setUrl,replaceState:setUrl}
const body = new HostNode('body')
globalThis.Node = HostNode
globalThis.document = { body,activeElement:null,createElement:tag=>new HostNode(tag),createElementNS:(_,tag)=>new HostNode(tag) }
const walk = root => [root,...root.children.flatMap(c=>c instanceof HostNode ? walk(c) : [])]
const flush = () => new Promise(resolve=>setImmediate(resolve))
const requests = []
try {
  const main = new HostNode('main')
  const options = {conversion:{state:'available',currencies:['CNY','EUR']}}
  for (const name of ['shops','sites','portfolios','owners','campaigns']) options[name] = {state:'available',options:[{id:'1',label:'合成选项'}]}
  const api = createAdvertising(main,async(path,payload)=>{
    requests.push({path,payload})
    if (path === '/api/ads/options') return options
    if (path === '/api/ads/categories/query') return summary(payload)
    if (path.includes('/budget-usage?')) return budgetResponse
    if (payload) return list(payload)
    if (path.includes('/adGroups?')) return {...list(sub),queryEcho:sub,rows:[{adGroupId:'g1',name:'合成广告组',state:{stateCode:'enabled'},metrics:{cost:zero}}]}
    return {completeness:'complete',queryEcho:address,item:{identity,overview:null}}
  })
  api.enter(); await flush()
  assert.equal(walk(main).find(n=>n.tagName==='select' && n.value==='last30').value,'last30')
  assert.equal(walk(main).filter(n=>n.tagName==='select' && n.multiple).length,5)
  assert.ok(walk(main).some(n=>n.textContent==='合成活动'))
  walk(main).find(n=>n.textContent==='合成活动').emit('click'); await flush()
  const dialog = body.children.at(-1)
  assert.equal(dialog.open,true)
  assert.equal(decodeAdvertising(location.search).detail.campaignId,'c1')
  assert.equal(new URLSearchParams(location.search).get('cur'),'EUR')
  walk(dialog).find(n=>n.tagName==='button' && n.textContent==='广告组').emit('click'); await flush()
  assert.ok(requests.at(-1).path.includes('/49/c1/adGroups?'))
  assert.ok(walk(dialog).some(n=>n.textContent==='合成广告组'))
  walk(dialog).find(n=>n.tagName==='button' && n.textContent==='预算日证据').emit('click'); await flush()
  assert.ok(walk(dialog).some(n=>n.textContent.includes('最后已知日预算')))
  api.stop(); assert.equal(dialog.open,false)
  assert.equal(requests.length,6)
  api.enter(); await flush()
  const restoredDialog = body.children.at(-1)
  assert.equal(restoredDialog.open,true)
  assert.equal(decodeAdvertising(location.search).detail.marketId,'49')
  api.stop()
  console.log('advertising: contracts, URL/deep-link restore, category summary and DOM-host detail/budget lifecycle passed (synthetic; no network/browser)')
} finally { globalThis.document = oldDocument; globalThis.Node = oldNode; globalThis.location = oldLocation; globalThis.history = oldHistory }
