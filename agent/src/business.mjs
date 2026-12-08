import { randomUUID } from 'node:crypto';
import { AgentError, invalid } from './errors.mjs';
import { DEFAULT_RUN_LIMITS } from './settings.mjs';

const BASE = 'http://127.0.0.1:5174';
const ROOT = '/api/business-diagnostics/';
const CURRENCIES = ['original', 'CNY', 'EUR', 'GBP', 'USD'];
const SCOPE_KEYS = ['sourceAccount', 'marketId', 'asin', 'endDate', 'displayCurrency'];
const AD_KEYS = ['level', 'adType', 'campaignId', 'adGroupId', 'targetFamily', 'targetId'];
function object(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function date(value) { return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value; }
function id(value) { return typeof value === 'string' && value.length > 0 && value.length <= 160 && !/[\u0000-\u001f]/.test(value); }
const error = (code, message) => new AgentError(503, code, message);

export class BusinessClient {
  constructor(request = fetch) { this.request = request; }
  async get(route, query = {}, signal) {
    if (!['options', 'asin', 'advertising'].includes(route)) throw error('businessRouteDenied', '不允许的经营查询接口。');
    const url = new URL(ROOT + route, BASE);
    for (const [key, value] of Object.entries(query)) if (value !== null && value !== undefined) url.searchParams.set(key, String(value));
    const timeout = AbortSignal.timeout(25000);
    try {
      const response = await this.request(url, { method: 'GET', headers: { Accept: 'application/json' }, redirect: 'error', signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
      if (!response.ok) { await response.body?.cancel(); throw error('businessUnavailable', `经营接口不可用（HTTP ${response.status}），未采集或重试。`); }
      if (!response.body) throw error('businessInvalid', '经营接口返回为空。');
      const reader = response.body.getReader(); let size = 0; const chunks = [];
      try {
        for (;;) {
          const { done, value } = await reader.read(); if (done) break;
          size += value.byteLength;
          if (size > 2 * 1024 * 1024) throw error('businessTooLarge', '经营响应超过2MiB，请缩小查询范围；未将部分结果冒充完整。');
          chunks.push(Buffer.from(value));
        }
      } finally { await reader.cancel().catch(() => {}); }
      let data;
      try { data = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw error('businessInvalid', '经营接口不是有效JSON。'); }
      if (!object(data)) throw error('businessInvalid', '经营接口响应格式不正确。');
      if (route !== 'options') {
        for (const key of SCOPE_KEYS) if (data.queryEcho?.[key] !== query[key]) throw error('businessScopeMismatch', '经营响应与会话范围不一致，已拒绝使用。');
        if (data.queryEcho?.route !== route) throw error('businessScopeMismatch', '经营响应接口身份不一致。');
        const required = ['source', 'publication', 'coverage', 'completeness', 'conversion', 'warnings', 'generatedAt', ...(route === 'asin' ? ['windows', 'performance', 'trend30', 'stock', 'advertising', 'profitBridge', 'findings'] : ['totals', 'parent'])];
        for (const key of required) if (!(key in data)) throw error('businessInvalid', '经营响应缺少来源或完整性字段。');
        if (route === 'asin' && SCOPE_KEYS.slice(0, 3).some(key => data.identity?.[key] !== query[key])) throw error('businessScopeMismatch', '商品证据身份不一致。');
        if (route === 'advertising') {
          const expectedAd = { ...query };
          if (query.level === 'campaign') expectedAd.campaignId = null;
          if (['campaign', 'adGroup'].includes(query.level)) { expectedAd.adGroupId = null; expectedAd.targetFamily = null; expectedAd.targetId = null; }
          for (const key of AD_KEYS) if ((data.queryEcho[key] ?? '') !== (expectedAd[key] ?? '')) throw error('businessScopeMismatch', '广告响应的父级身份不一致。');
          if (data.page !== query.page || data.pageSize !== query.pageSize || !Array.isArray(data.children) || !Number.isSafeInteger(data.total) || data.total < 0 || data.children.length > query.pageSize || data.count !== data.children.length) throw error('businessInvalid', '广告分页信息不完整。');
        }
      }
      return data;
    } catch (caught) {
      if (caught instanceof AgentError) throw caught;
      throw error(signal?.aborted ? 'businessCancelled' : timeout.aborted ? 'businessTimeout' : 'businessUnavailable', signal?.aborted ? '经营查询已取消。' : timeout.aborted ? '经营查询超时，未自动重试。' : '无法连接本地工作台经营接口。');
    }
  }
  async options(signal) {
    const data = await this.get('options', {}, signal);
    if (!Array.isArray(data.shops) || !date(data.defaultEndDate) || !date(data.businessDate) || typeof data.timeZone !== 'string' || !Array.isArray(data.currencies?.modes)) throw error('businessInvalid', '经营范围选项格式不正确。');
    const shops = data.shops.map(shop => {
      if (!id(shop.sourceAccount) || !id(shop.marketId) || typeof shop.label !== 'string') throw error('businessInvalid', '店铺身份不完整。');
      return { sourceAccount: shop.sourceAccount, marketId: shop.marketId, label: shop.label, siteCode: shop.siteCode ?? null };
    });
    return { available: true, businessDate: data.businessDate, defaultEndDate: data.defaultEndDate, timeZone: data.timeZone, currencies: data.currencies.modes.filter(value => CURRENCIES.includes(value) && (value === 'original' || data.currencies.state === 'available')), shops };
  }
  async validateScope(input, signal) {
    if (input === null || input === undefined) return null;
    if (!object(input) || !id(input.sourceAccount) || !id(input.marketId) || typeof input.asin !== 'string' || !/^[A-Z0-9]{10}$/.test(input.asin.trim().toUpperCase()) || !date(input.endDate) || !CURRENCIES.includes(input.displayCurrency)) invalid('请选择准确店铺、10位ASIN、截止日期和币种。');
    const options = await this.options(signal);
    if (!options.shops.some(shop => shop.sourceAccount === input.sourceAccount && shop.marketId === input.marketId) || input.endDate > options.defaultEndDate || !options.currencies.includes(input.displayCurrency)) invalid('经营范围不在已发布店铺/日期/币种选项内。');
    return { sourceAccount: input.sourceAccount, marketId: input.marketId, asin: input.asin.trim().toUpperCase(), endDate: input.endDate, displayCurrency: input.displayCurrency };
  }
}

export function sameScope(a, b) { return a == null && b == null || object(a) && object(b) && SCOPE_KEYS.every(key => a[key] === b[key]); }
function adIdentity(args) { return JSON.stringify(AD_KEYS.map(key => args[key] ?? '')); }
function parametersOf(drill) {
  const p = drill?.parameters;
  if (!object(p) || drill.endpoint !== ROOT + 'advertising') return null;
  const params = { level: p.level ?? drill.level, adType: p.adType ?? 'all', campaignId: p.campaignId || null, adGroupId: p.adGroupId || null, targetFamily: p.targetFamily || 'all', targetId: p.targetId || null };
  return ['campaign', 'adGroup', 'target', 'searchTerm'].includes(params.level) ? params : null;
}
const metadata = data => Object.fromEntries(['queryEcho', 'generatedAt', 'businessDate', 'endDate', 'source', 'publication', 'windows', 'coverage', 'completeness', 'conversion', 'warnings'].map(key => [key, data[key]]));

export function businessTools({ client, scope, saveEvidence, priorEvidence = [], signal, maxReads = DEFAULT_RUN_LIMITS.maxBusinessReads, budget = null }) {
  const allowed = new Set([adIdentity({ level: 'campaign', adType: 'all', targetFamily: 'all' })]);
  let detailPromise; let reads = 0;
  function admit(data) {
    const rows = [...(data.advertising?.campaignRoots ?? []), ...(data.children ?? [])];
    for (const row of rows) {
      const p = parametersOf(row.drill);
      if (p && (!row.drill.parameters.asin || row.drill.parameters.asin === scope.asin)) allowed.add(adIdentity(p));
    }
  }
  for (const item of priorEvidence) if (sameScope(item.reference?.scope, scope)) admit(item.data);
  // Callers validate parameters before reaching load, so a rejected call spends no read; an admitted HTTP
  // attempt counts even when the request itself fails. Only actual business HTTP is counted.
  async function load(route, query) {
    budget?.claim('reads');
    if (maxReads !== null && reads >= maxReads) throw error('businessReadLimit', `本轮经营查询已达${maxReads}次上限，请继续追问。`);
    reads += 1;
    const result = await client.get(route, query, signal);
    admit(result);
    return result;
  }
  const detail = () => detailPromise ??= load('asin', scope);
  async function evidence(toolName, route, query, data) {
    const reference = {
      id: randomUUID(), toolName, retrievedAt: new Date().toISOString(), scope: { ...scope }, endpoint: ROOT + route,
      query: Object.fromEntries(Object.entries(query).filter(([, value]) => value != null).map(([key, value]) => [key, String(value)])),
      generatedAt: data.generatedAt ?? null, completeness: data.completeness ?? null,
      truncated: route === 'advertising' && data.total > data.count,
      link: '/overview/diagnostics?' + new URLSearchParams({ acct: scope.sourceAccount, mkt: scope.marketId, asin: scope.asin, end: scope.endDate, cur: scope.displayCurrency }),
    };
    const content = JSON.stringify({ reference, data, note: '来自既有只读经营接口；金额字符串和null保持。库存是当前区域快照，广告层级/共享ASIN不能相加或分摊。' });
    if (Buffer.byteLength(content) > 120000) throw error('businessEvidenceTooLarge', '本次证据超过模型单次读取限制，请选择更具体工具或减少广告页大小；未返回截断的假完整结果。');
    await saveEvidence({ reference, data });
    return { content: [{ type: 'text', text: content }], details: { evidenceId: reference.id } };
  }
  const schema = { type: 'object', properties: {}, additionalProperties: false };
  function plain(name, label, description, project) {
    return { name, label, description, parameters: schema, execute: async (_id, args) => {
      if (Object.keys(args).length) invalid('此工具不允许更改会话范围。');
      const data = await detail();
      return evidence(name, 'asin', scope, project(data));
    } };
  }
  return [
    plain('business_asin_overview', '商品经营概况', 'Read the bound ASIN exact sales/profit windows, findings and associated advertising identities. No scope parameters. Null is unknown, not zero. Follow returned drill parameters for advertising.', data => ({ ...metadata(data), identity: data.identity, performance: data.performance, findings: data.findings, profitBridge: data.profitBridge, stock: data.stock, advertising: data.advertising })),
    plain('business_sales_windows', '销量与时间窗口', 'Read bound ASIN 30-day trend and backend-computed 7/14/30-day metrics plus nonoverlapping recent7/previous7 periods. Do not average ratios or invent missing dates.', data => ({ ...metadata(data), identity: data.identity, performance: data.performance, trend30: data.trend30, profitBridge: data.profitBridge })),
    plain('business_inventory', '区域库存证据', 'Read bound ASIN CURRENT regional FBA snapshot and backend sellable-days denominator. This is not historical stock at the sales end date; shared EU stock is not multiplied by sites.', data => ({ ...metadata(data), identity: data.identity, stock: data.stock })),
    { name: 'business_advertising', label: '广告证据下钻', description: 'Read exact evidence-derived advertising drill identity inside the bound ASIN. Start at campaign/all or copy prior returned drill.parameters. Each page is partial if total>count; never sum different levels or allocate shared ASIN cost.', parameters: { type: 'object', properties: {
      level: { type: 'string', enum: ['campaign', 'adGroup', 'target', 'searchTerm'] }, adType: { type: 'string', enum: ['all', 'SP', 'SB', 'SD'] },
      campaignId: { type: 'string' }, adGroupId: { type: 'string' }, targetFamily: { type: 'string', enum: ['all', 'keyword', 'productTarget'] }, targetId: { type: 'string' },
      page: { type: 'integer', minimum: 1, maximum: 100000 }, pageSize: { type: 'integer', minimum: 1, maximum: 50 },
    }, required: ['level'], additionalProperties: false }, execute: async (_id, args) => {
      if (Object.keys(args).some(key => ![...AD_KEYS, 'page', 'pageSize'].includes(key))) invalid('广告工具不允许更改会话范围。');
      const query = { ...scope, level: args.level, adType: args.adType ?? 'all', campaignId: args.campaignId || null, adGroupId: args.adGroupId || null, targetFamily: args.targetFamily || 'all', targetId: args.targetId || null, page: args.page ?? 1, pageSize: args.pageSize ?? 25 };
      if (!Number.isInteger(query.page) || query.page < 1 || query.page > 100000 || !Number.isInteger(query.pageSize) || query.pageSize < 1 || query.pageSize > 50) invalid('广告分页超出范围。');
      if (!allowed.has(adIdentity(query))) await detail();
      if (!allowed.has(adIdentity(query))) invalid('广告父级不在当前会话已读取证据中，请先查询上一层并使用其下钻参数。');
      return evidence('business_advertising', 'advertising', query, await load('advertising', query));
    } },
  ];
}
