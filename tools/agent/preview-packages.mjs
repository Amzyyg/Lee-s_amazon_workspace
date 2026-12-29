#!/usr/bin/env node
// Local-only development preview harness for the Agent console and package UI.
// Synthetic auth, dataset and MCP fixtures. All upstream requests are handled in memory.
// Run manually with: node tools/agent/preview-packages.mjs
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createAgentHandler } from '../../agent/server.mjs';
import { jijiaSchemaRevision } from '../../agent/jijia-mcp.mjs';
import { jijiaSettingsPath } from '../../agent/jijia-settings.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const FRONTEND = join(ROOT, 'frontend');
const HOST = '127.0.0.1';
const PORT = 5187;
const ORIGIN = `http://${HOST}:${PORT}`;
const API_ORIGIN = 'http://127.0.0.1:5080';
const SESSION_TOKEN = 'c0'.repeat(32);
const SESSION_COOKIE = `yfn_admin_session=${SESSION_TOKEN}`;
const LOCAL_KEY = 'preview-test-only-local-key';
const TEST_HEADER = 'X-Yfn-Preview-Test-Only';
const SESSION_USER = '本地预览测试账号（TEST ONLY）';
const JIJIA_URL = 'https://mcpgateway.apist.gerpgo.com/mcp/gerp-store/streamable';
const JIJIA_APP_ID = 'preview-jijia-test-id';
const JIJIA_APP_KEY = 'preview-jijia-test-key';
const previewTool = {
  name: 'preview_inventory_aging',
  description: '隔离预览用库存库龄查询。',
  inputSchema: { type: 'object', additionalProperties: false, required: ['shop', 'region'], properties: {
    shop: { type: 'string', description: '指定账号。' },
    region: { type: 'string', enum: ['UK', 'EU'], description: '选择库存区域。' },
  } },
  annotations: { readOnlyHint: true },
};

const previewObject = (properties, required = Object.keys(properties)) =>
  ({ type: 'object', additionalProperties: false, properties, required });
const previewText = { type: 'string' };
const previewList = { type: 'array', items: previewText };
const previewPage = { page: { type: 'integer', minimum: 1 }, pagesize: { type: 'integer' } };
const previewDates = { beginDate: previewText, endDate: previewText };
const previewPresets = {
  stats: {
    name: 'post_operation_sts_salesAnalysis_page',
    inputSchema: previewObject({ ...previewPage, ...previewDates, groupByType: previewText,
      showCurrencyType: { type: 'string', const: 'YUAN' }, asin: previewText, msku: previewText },
    ['page', 'pagesize', 'beginDate', 'endDate', 'groupByType', 'showCurrencyType']),
    rows: [
      { marketId: 'UK', asin: 'B000000001', sku: 'PREVIEW-001', msku: 'PREVIEW-UK-001',
        orderProductSales: '120.25', orders: 10, unitsOrdered: 12, refunds: 1, returns: 1, returnProductSales: '8.00' },
      { marketId: 'DE', asin: 'B000000001', sku: 'PREVIEW-001', msku: 'PREVIEW-DE-001',
        orderProductSales: '45.60', orders: 4, unitsOrdered: 5, refunds: 0, returns: 0, returnProductSales: '0.00' },
    ],
  },
  store: {
    name: 'post_purchase_store_inventory_page',
    inputSchema: previewObject({ request: previewObject({ ...previewPage, filterQuantity: { type: 'boolean', const: false },
      asinList: previewList, mskuList: previewList, skuList: previewList }, ['page', 'pagesize', 'filterQuantity']) }),
    rows: [
      { warehouseId: 'W-UK', warehouseType: 'FBA', asin: 'B000000001', msku: 'PREVIEW-UK-001', sku: 'PREVIEW-001',
        availableQuantity: 32, reservedQuantity: 4, inboundQuantity: 10, inventoryQuantity: 36, defectiveQuantity: 0,
        inventoryAge0to1Month: '5', inventoryAge1to2Month: 6, inventoryAge2to3Month: 7, inventoryAge3to6Month: 8,
        inventoryAge6to9Month: '3', inventoryAge9to12Month: '2', inventoryAge12MonthUp: '1' },
      { warehouseId: 'W-DOM', warehouseType: 'DOMESTIC', asin: 'B000000002', msku: 'PREVIEW-DE-002', sku: 'PREVIEW-002',
        availableQuantity: 12, reservedQuantity: 0, inboundQuantity: 0, inventoryQuantity: 12, defectiveQuantity: 0 },
    ],
  },
};

const previewJijia = {
  appId: JIJIA_APP_ID, appKey: JIJIA_APP_KEY, tools: [{
    id: 'preview-aging', label: '积加库存库龄（预览）', description: '模拟自有账号的只读库存快照。',
    module: 'store', tool: previewTool.name, schemaRevision: jijiaSchemaRevision(previewTool),
    review: 'owned-free-read-only', evidence: '隔离预览数据。',
    fixedArgs: { shop: 'AZ01' }, scope: [{ arg: 'shop', rowPath: 'shop', label: '账号' }],
    inputs: [{ id: 'region', arg: 'region', label: '区域', type: 'enum', required: true, options: ['UK', 'EU'], default: 'UK' }],
    output: { rowsPath: 'rows', totalPath: 'total', asOfPath: 'asOf', columns: [
      { id: 'bucket', label: '库龄', path: 'bucket' }, { id: 'quantity', label: '库龄数量', path: 'quantity' },
      { id: 'value', label: '库龄货值', path: 'value' }, { id: 'currency', label: '币种', path: 'currency' },
    ] },
  }],
};

function jsonResponse(status, body, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', [TEST_HEADER]: 'true', ...headers },
  });
}

function agingMetric(value) {
  return { value, knownValue: value ?? '0', missingRows: value === null ? 1 : 0 };
}

function agingFixture(shop, region) {
  const metric = agingMetric;
  return {
    queryEcho: { shop, region },
    currency: 'CNY',
    unit: 'yuan',
    // Intentionally stale relative to the order-time fixture: one visibly stale source.
    asOf: '2026-12-18T06:30:00+08:00',
    completeness: 'complete',
    rowCount: 128,
    warnings: [],
    quality: { ageBalanceMismatchRows: 0, missingSkuRows: 0 },
    summary: {
      inventoryValue: metric('1286450.50'),
      sellingValue: metric('986200.00'),
      transitValue: metric('142300.00'),
      sellingQuantity: metric('11970'),
      over90Quantity: metric('1930'),
      over180Quantity: metric('640'),
      over90Ratio: '0.1612',
      over180Ratio: '0.0535',
      over90SkuCount: 46,
      over180SkuCount: 18,
    },
    buckets: [
      { key: 'age0To30', minDays: 0, maxDays: 30, quantity: metric('5240'), value: metric('524000.00') },
      { key: 'age31To60', minDays: 31, maxDays: 60, quantity: metric('3110'), value: metric('311200.30') },
      { key: 'age61To90', minDays: 61, maxDays: 90, quantity: metric('1690'), value: metric('198400.20') },
      { key: 'age91To180', minDays: 91, maxDays: 180, quantity: metric('1290'), value: metric('152800.00') },
      { key: 'ageOver180', minDays: 181, maxDays: null, quantity: metric('640'), value: metric('100050.00') },
    ],
    categories: [
      { categoryCode: 'garden-hoses', categoryName: '花园水管', quantity: metric('860'), skuCount: 24 },
      { categoryCode: 'storage-racks', categoryName: '收纳置物架', quantity: metric('540'), skuCount: 14 },
      { categoryCode: 'kitchen-gadgets', categoryName: '厨房小工具', quantity: metric('530'), skuCount: 8 },
    ],
  };
}

const ORDER_END = '2026-12-25';
const HOUR_BASE = [1, 0, 0, 0, 0, 1, 2, 3, 4, 6, 8, 9, 7, 5, 5, 6, 6, 7, 9, 11, 10, 8, 6, 4];
const DAY_FACTOR = [0.8, 0.9, 1, 1, 1.05, 1.1, 1.25];
const COUNTRY_LABELS = { GB: '英国站', DE: '德国站', FR: '法国站', IT: '意大利站', ES: '西班牙站' };
const COUNTRY_ZONES = { GB: 'Europe/London', DE: 'Europe/Berlin', FR: 'Europe/Paris', IT: 'Europe/Rome', ES: 'Europe/Madrid' };

function isoDay(date) {
  return date.toISOString().slice(0, 10);
}

function orderBlock(weeks, scale = 1) {
  const end = new Date(`${ORDER_END}T00:00:00Z`);
  const start = new Date(end);
  start.setUTCDate(end.getUTCDate() - weeks * 7 + 1);
  const weekdayCounts = Array(7).fill(0);
  for (let d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) weekdayCounts[d.getUTCDay()] += 1;
  const cells = Array.from({ length: 7 }, (_, day) => Array.from({ length: 24 }, (_, hour) => {
    const orders = Math.max(0, Math.round(HOUR_BASE[hour] * DAY_FACTOR[day] * scale));
    return { orders, units: orders === 0 ? 0 : orders + Math.ceil(orders * 0.22) };
  }));
  const byHour = Array.from({ length: 24 }, (_, hour) => cells.reduce((sum, row) => {
    const cell = row[hour];
    return { orders: sum.orders + cell.orders, units: sum.units + cell.units };
  }, { orders: 0, units: 0 }));
  const byWeekday = cells.map((row) => row.reduce((sum, cell) => ({
    orders: sum.orders + cell.orders, units: sum.units + cell.units,
  }), { orders: 0, units: 0 }));
  const total = byWeekday.reduce((sum, day) => ({ orders: sum.orders + day.orders, units: sum.units + day.units }), { orders: 0, units: 0 });
  return {
    cells, byHour, byWeekday, total, missingHour: { orders: 0, units: 0 },
    period: {
      mode: 'week', weeks, requestedStart: isoDay(start), requestedEnd: ORDER_END,
      start: isoDay(start), end: ORDER_END, calendarDays: weeks * 7, weekdayCounts, excludedDates: [],
    },
  };
}

function orderTimeFixture(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return { status: 400, body: { title: 'Invalid order-time request.' } };
  const periodMode = body.periodMode ?? 'week';
  const weeks = body.weeks ?? 4;
  if (periodMode !== 'week' || ![4, 8, 12].includes(weeks)) return { status: 400, body: { title: 'Invalid order-time period.' } };
  const rawCodes = Array.isArray(body.countryCodes) ? body.countryCodes : ['GB'];
  const codes = rawCodes.map((code) => String(code).trim().toUpperCase()).filter((code) => code !== '');
  if (codes.length === 0 || codes.some((code) => !/^[A-Z]{2}$/.test(code))) return { status: 400, body: { title: 'Invalid order-time country.' } };
  const compare = body.compare ?? 'none';
  if (!['none', 'previous', 'lastYear'].includes(compare)) return { status: 400, body: { title: 'Invalid order-time comparison.' } };
  const current = orderBlock(weeks);
  const comparison = compare === 'none' ? null : orderBlock(weeks, 0.9);
  const slice = (block) => block ? { cells: block.cells, total: block.total, missingHour: block.missingHour } : null;
  return {
    body: {
      current, comparison,
      sites: [...new Set(codes)].map((code) => ({
        code, label: COUNTRY_LABELS[code] ?? `${code}站`, timeZones: [COUNTRY_ZONES[code] ?? 'UTC'],
        current: slice(current), comparison: slice(comparison),
      })),
      coverage: { state: 'complete', verifiedThrough: ORDER_END, gapDates: [], categoryState: 'complete' },
      timeZones: [...new Set([...new Set(codes)].map((code) => COUNTRY_ZONES[code] ?? 'UTC'))],
      // Fresh relative to the stale inventory-aging source above.
      asOf: '2026-12-25T22:10:00+08:00',
    },
  };
}

function agingParams(url) {
  const shop = url.searchParams.get('shop') ?? 'all';
  const region = url.searchParams.get('region') ?? 'all';
  if (!['all', 'AZ01', 'AZ12'].includes(shop) || !['all', 'UK', 'EU'].includes(region)) return null;
  return { shop, region };
}

function salesFixture(body) {
  return {
    rows: [
      { identity: { sourceAccount: 'AZ01', shopId: 'AZ01', marketId: 'GB', asin: 'B000TEST01', sku: 'FIXTURE-01', currency: 'GBP' },
        metrics: { sales: { value: '3810.40' }, orders: { value: '142' }, units: { value: '168' } } },
      { identity: { sourceAccount: 'AZ12', shopId: 'AZ12', marketId: 'DE', asin: 'B000TEST02', sku: 'FIXTURE-02', currency: 'EUR' },
        metrics: { sales: { value: '2367.20' }, orders: { value: '109' }, units: { value: '128' } } },
    ].filter(({ identity }) => (!body.siteIds || body.siteIds.includes(identity.marketId)) &&
      (!body.asinSkuTerms?.length || body.asinSkuTerms.some(term =>
        [identity.asin, identity.sku].some(value => value.toLowerCase().includes(term.toLowerCase()))))),
    page: body.page ?? 1, pageSize: body.pageSize ?? 25, completeness: 'complete', asOf: '2026-12-25T22:10:00+08:00',
  };
}

function createOfflineFetch() {
  return async (input, init = {}) => {
    const raw = typeof input === 'string' ? input : input?.href ?? String(input);
    let url;
    try { url = new URL(raw); } catch { throw new Error('OFFLINE_PREVIEW_REJECTED'); }
    if (url.origin !== API_ORIGIN) throw new Error('OFFLINE_PREVIEW_REJECTED');
    const method = String(init.method ?? 'GET').toUpperCase();
    const headers = new Headers(init.headers);
    if (url.pathname === '/api/auth/verify') {
      if (method !== 'GET') throw new Error('OFFLINE_PREVIEW_REJECTED');
      const allowed = headers.get('cookie') === SESSION_COOKIE && headers.get('x-yfn-local-key') === LOCAL_KEY;
      return new Response(null, { status: allowed ? 204 : 401, headers: { [TEST_HEADER]: 'true' } });
    }
    if (url.pathname === '/api/inventory/aging') {
      if (method !== 'GET') throw new Error('OFFLINE_PREVIEW_REJECTED');
      const params = agingParams(url);
      if (params === null) return jsonResponse(400, { title: 'Unknown inventory aging shop or region.' });
      return jsonResponse(200, agingFixture(params.shop, params.region));
    }
    if (url.pathname === '/api/sales/order-time/query') {
      if (method !== 'POST') throw new Error('OFFLINE_PREVIEW_REJECTED');
      let body;
      try { body = JSON.parse(String(init.body ?? '')); } catch { return jsonResponse(400, { title: 'Invalid order-time request.' }); }
      const fixture = orderTimeFixture(body);
      return jsonResponse(fixture.status ?? 200, fixture.body ?? fixture);
    }
    if (['/api/sales/salesAnalysis/query', '/api/sales/productAnalyzeMultiIndex/query'].includes(url.pathname) && method === 'POST') {
      const fixture = salesFixture(JSON.parse(init.body));
      const total = fixture.rows.length;
      return jsonResponse(200, { ...fixture, total, rows: fixture.page === 1 ? fixture.rows : [] });
    }
    throw new Error('OFFLINE_PREVIEW_REJECTED');
  };
}

async function previewJijiaFetch(url, options) {
  const headers = new Headers(options.headers);
  if (options.method !== 'POST' || options.redirect !== 'error' || headers.has('cookie') || headers.has('x-yfn-local-key')) {
    throw new Error('OFFLINE_PREVIEW_REJECTED');
  }
  if (headers.get('x-app-id') !== JIJIA_APP_ID || headers.get('x-app-key') !== JIJIA_APP_KEY) {
    return new Response(null, { status: 403 });
  }
  const module = /^https:\/\/mcpgateway\.apist\.gerpgo\.com\/mcp\/gerp-([a-z-]+)\/streamable$/.exec(url);
  if (!module) throw new Error('OFFLINE_PREVIEW_REJECTED');
  const { id, method, params } = JSON.parse(options.body);
  const reply = result => jsonResponse(200, { jsonrpc: '2.0', id, result });
  if (method === 'initialize') return reply({ protocolVersion: '2025-11-25', capabilities: { tools: {} } });
  if (method === 'notifications/initialized') return new Response(null, { status: 202 });
  const preset = previewPresets[module[1]];
  if (method === 'tools/list') {
    const tools = url === JIJIA_URL ? [previewTool] : [];
    if (preset) tools.push({ name: preset.name, inputSchema: preset.inputSchema, annotations: { readOnlyHint: true } });
    return reply({ tools });
  }
  if (method === 'tools/call' && preset && params.name === preset.name) {
    const { request, ...direct } = params.arguments;
    const args = request ?? direct;
    const matching = preset.rows.filter(row =>
      (!args.asin || row.asin === args.asin) && (!args.asinList || args.asinList.includes(row.asin)) &&
      (!args.msku || row.msku === args.msku) && (!args.mskuList || args.mskuList.includes(row.msku)) &&
      (!args.skuList || args.skuList.includes(row.sku)));
    const start = (args.page - 1) * args.pagesize;
    return reply({ structuredContent: { code: 200, data: { rows: matching.slice(start, start + args.pagesize), total: matching.length } } });
  }
  if (url === JIJIA_URL && method === 'tools/call' && params.name === previewTool.name && params.arguments.shop === 'AZ01' &&
      ['UK', 'EU'].includes(params.arguments.region)) {
    const snapshot = agingFixture(params.arguments.shop, params.arguments.region);
    const labels = ['0–30 天', '31–60 天', '61–90 天', '91–180 天', '181 天及以上'];
    const rows = snapshot.buckets.map((bucket, index) => ({ shop: params.arguments.shop, bucket: labels[index],
      quantity: bucket.quantity.value, value: bucket.value.value, currency: snapshot.currency }));
    return reply({ structuredContent: { rows, total: rows.length, asOf: snapshot.asOf } });
  }
  throw new Error('OFFLINE_PREVIEW_REJECTED');
}

export function invokeAgent(handler, method, url, { headers = {}, body = '' } = {}) {
  const payload = Buffer.from(body, 'utf8');
  const requestHeaders = {
    host: `${HOST}:${PORT}`,
    'content-length': String(payload.length),
    ...headers,
  };
  const req = {
    method, url, headers: requestHeaders,
    async *iterator() { if (payload.length > 0) yield payload; },
    on() {}, once() {}, off() {},
  };
  let status = 200;
  let ended = false;
  const chunks = [];
  const responseHeaders = {};
  let finish;
  const done = new Promise((resolve) => { finish = resolve; });
  const res = {
    get headersSent() { return ended; },
    setHeader(name, value) { responseHeaders[String(name).toLowerCase()] = value; },
    writeHead(code, values = {}) { status = code; for (const [name, value] of Object.entries(values)) responseHeaders[name.toLowerCase()] = value; },
    end(chunk) { if (chunk !== undefined) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk))); ended = true; finish(); },
    on() {}, once() {}, off() {},
  };
  Promise.resolve(handler(req, res)).catch(() => {
    if (!ended) { status = 500; chunks.push(Buffer.from(JSON.stringify({ code: 'previewError' }))); ended = true; finish(); }
  });
  return done.then(() => ({ status, headers: responseHeaders, body: Buffer.concat(chunks).toString('utf8') }));
}

async function bootstrapExamples(handler) {
  const headers = { accept: 'application/json', cookie: SESSION_COOKIE };
  const base = await invokeAgent(handler, 'GET', '/api/agent/v2/packages', { headers });
  if (base.status === 404) {
    console.log('[preview] package routes are not in this backend yet; no package mock routes were added.');
    return;
  }
  if (base.status !== 200) {
    console.log(`[preview] package bootstrap skipped (HTTP ${base.status}); use the package UI import example instead.`);
    return;
  }
  let snapshot;
  try { snapshot = JSON.parse(base.body); } catch { return; }
  if (!snapshot || snapshot.writable !== true || snapshot.management !== 'login' || !Array.isArray(snapshot.examples) || snapshot.examples.length === 0) return;
  const existing = new Set((Array.isArray(snapshot.packages) ? snapshot.packages : []).map((item) => item.id));
  let revision = snapshot.revision;
  for (const manifest of snapshot.examples) {
    if (!manifest || existing.has(manifest.id)) continue;
    const response = await invokeAgent(handler, 'POST', '/api/agent/v2/packages/drafts', {
      headers: { accept: 'application/json', origin: ORIGIN, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json', cookie: SESSION_COOKIE },
      body: JSON.stringify({ revision, manifest }),
    });
    if (response.status !== 200) {
      console.log(`[preview] package example draft skipped (HTTP ${response.status}); use the package UI import example instead.`);
      return;
    }
    let next;
    try { next = JSON.parse(response.body); } catch { return; }
    if (typeof next?.revision !== 'number') return;
    revision = next.revision;
    existing.add(manifest.id);
  }
  if (existing.size > 0) console.log('[preview] package example drafts bootstrapped through real package routes (temp directory only).');
}

function sendJson(res, status, body, headers = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    [TEST_HEADER]: 'true',
    ...headers,
  });
  res.end(JSON.stringify(body));
}

function sessionBody() {
  return {
    configured: true,
    authenticated: true,
    username: SESSION_USER,
    expiresAt: new Date(Date.now() + 8 * 3600 * 1000).toISOString(),
  };
}

function isSensitivePath(rawUrl) {
  let decoded;
  try { decoded = decodeURIComponent(rawUrl.split('?')[0]); } catch { return true; }
  if (decoded.includes('\0')) return true;
  return decoded.split('/').some((segment) => segment === '..' || segment === 'private' || segment === '.git' ||
    segment === '.env' || segment.startsWith('.env.'));
}

function isBlockedAgentWrite(pathOnly, method) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(method)) return false;
  if (method === 'POST' && ['/api/agent/v2/internal-data/discover', '/api/agent/v2/internal-data/query',
    jijiaSettingsPath].includes(pathOnly)) return false;
  return pathOnly !== '/api/agent/v2/packages' && !pathOnly.startsWith('/api/agent/v2/packages/');
}

function createPreviewMiddleware({ agentHandler }) {
  return async function previewMiddleware(req, res, next) {
    if (req.headers.host !== `${HOST}:${PORT}`) return sendJson(res, 403, { code: 'originRejected', message: '仅允许本机预览访问。' });
    const origin = req.headers.origin;
    if ((origin !== undefined && origin !== ORIGIN) || req.headers['sec-fetch-site'] === 'cross-site') {
      return sendJson(res, 403, { code: 'originRejected', message: '请求来源不符合要求。' });
    }
    const method = req.method ?? 'GET';
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && origin !== ORIGIN) {
      return sendJson(res, 403, { code: 'originRejected', message: '请求来源不符合要求。' });
    }
    if (isSensitivePath(req.url ?? '/')) return sendJson(res, 403, { code: 'forbiddenPath', message: '该路径不可访问。' });
    const pathOnly = (req.url ?? '/').split('?')[0];
    if (pathOnly !== '/api' && !pathOnly.startsWith('/api/')) return next();
    res.setHeader(TEST_HEADER, 'true');
    if (pathOnly === '/api/auth/session' && method === 'GET') {
      // Server-only synthetic session; never sets, clears or reads a browser cookie.
      return sendJson(res, 200, sessionBody());
    }
    if (pathOnly === '/api/auth/logout' && method === 'POST') {
      return sendJson(res, 200, { ok: true });
    }
    if (pathOnly === '/api/auth/verify' && method === 'GET') {
      res.writeHead(204, { [TEST_HEADER]: 'true' });
      return res.end();
    }
    if (pathOnly === '/api/auth/login') {
      return sendJson(res, 404, { code: 'notFound', message: '本地预览自动登录，不接收账号密码。' });
    }
    if (pathOnly === '/api/agent/v2' || pathOnly.startsWith('/api/agent/v2/')) {
      if (isBlockedAgentWrite(pathOnly, method)) {
        return sendJson(res, 403, { code: 'previewReadOnly', message: '本地预览仅允许查询夹具和操作预览功能包。' });
      }
      // Ignore all browser credentials and inject the server-only synthetic cookie before dispatch.
      for (const name of Object.keys(req.headers)) {
        const lower = name.toLowerCase();
        if (lower === 'authorization' || lower === 'cookie' || lower.startsWith('x-yfn-')) delete req.headers[name];
      }
      req.headers.cookie = SESSION_COOKIE;
      await agentHandler(req, res);
      return;
    }
    return sendJson(res, 404, { code: 'notFound', message: '本地预览测试仅提供登录与 Agent 接口。' });
  };
}

export function createPreviewAgent(settingsDirectory, packagesDirectory) {
  const fetchImpl = createOfflineFetch();
  const channel = {
    id: 'preview-fixture',
    name: '本地预览测试渠道',
    api: 'openai-completions',
    baseUrl: 'http://127.0.0.1:9/preview-fixture',
    apiKey: 'preview-test-only-key',
    models: [{ id: 'preview-fixture-model', reasoning: true, thinking: ['low', 'medium', 'high'] }],
  };
  return createAgentHandler({
    localKey: LOCAL_KEY, origin: ORIGIN, port: 5092, channels: [channel], settingsDirectory, packagesDirectory, packageManagement: 'login',
    jijia: previewJijia,
  }, {
    listModels: (channels) => channels.flatMap((item) => item.models
      .filter((model) => model.enabled !== false)
      .map((model) => ({ channel: item.id, model: model.id, ready: true }))),
    runTurn: async () => { throw new Error('OFFLINE_PREVIEW_MODEL_DISABLED'); },
    probe: async () => { throw new Error('OFFLINE_PREVIEW_PROBE_DISABLED'); },
    fetchImpl,
    jijiaFetch: previewJijiaFetch,
    internalDataPreview: true,
    getResearchSnapshot: () => { throw new Error('OFFLINE_PREVIEW_RESEARCH_DISABLED'); },
    mcpRequest: () => Promise.reject(Object.assign(new Error('offline'), { code: 'ENOENT', connected: false })),
  });
}

async function main() {
  const tempRoot = mkdtempSync(join(tmpdir(), 'yfn-preview-packages-'));
  const settingsDirectory = join(tempRoot, 'settings');
  const packagesDirectory = join(tempRoot, 'packages');
  const viteCacheDirectory = join(tempRoot, 'vite-cache');
  mkdirSync(settingsDirectory, { recursive: true });
  mkdirSync(packagesDirectory, { recursive: true });
  const agentHandler = createPreviewAgent(settingsDirectory, packagesDirectory);
  const previewMiddleware = createPreviewMiddleware({ agentHandler });
  const previewPlugin = {
    name: 'yfn-local-preview-test-only',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        Promise.resolve(previewMiddleware(req, res, next)).catch(() => {
          if (!res.headersSent) sendJson(res, 500, { code: 'previewError', message: '本地预览测试服务出错。' });
          else res.end();
        });
      });
    },
    transformIndexHtml(html) {
      const banner = '<div id="yfn-preview-test-only" style="position:fixed;right:8px;bottom:8px;z-index:9999;padding:2px 6px;border-radius:4px;background:rgba(124,45,18,.78);color:#fff;font:600 11px/1.4 system-ui,sans-serif;pointer-events:none;opacity:.86;">非真实数据</div>';
      return html.replace('<body>', `<body>${banner}`);
    },
  };
  const { createServer } = await import(pathToFileURL(join(FRONTEND, 'node_modules/vite/dist/node/index.js')).href);
  const vue = (await import(pathToFileURL(join(FRONTEND, 'node_modules/@vitejs/plugin-vue/dist/index.mjs')).href)).default;
  let vite = null;
  const cleanupTemp = () => { try { rmSync(tempRoot, { recursive: true, force: true }); } catch { /* best effort */ } };
  const close = async () => { try { await vite?.close(); } finally { cleanupTemp(); } };
  process.once('exit', cleanupTemp);
  process.once('SIGINT', () => { void close().finally(() => process.exit(0)); });
  process.once('SIGTERM', () => { void close().finally(() => process.exit(0)); });
  try {
    vite = await createServer({
      root: FRONTEND,
      configFile: false,
      cacheDir: viteCacheDirectory,
      appType: 'spa',
      clearScreen: false,
      logLevel: 'info',
      plugins: [previewPlugin, vue()],
      server: {
        host: HOST,
        port: PORT,
        strictPort: true,
        cors: false,
        hmr: false,
        open: false,
        allowedHosts: [HOST],
        fs: {
          strict: true,
          allow: [FRONTEND],
          deny: ['.env', '.env.*', '**/.git/**', '**/private/**'],
        },
      },
    });
    await vite.listen();
    console.log(`[preview] local TEST ONLY: ${ORIGIN}/agent/console`);
    await bootstrapExamples(agentHandler).catch(() => {});
    console.log('[preview] synthetic dataset and MCP fixtures only.');
  } catch (error) {
    await close();
    throw error;
  }
}

if (import.meta.main) main().catch((error) => {
  const code = error && typeof error.message === 'string' && /^[A-Z0-9_]+$/.test(error.message) ? error.message : 'PREVIEW_START_FAILED';
  console.error(code);
  process.exitCode = 1;
});
