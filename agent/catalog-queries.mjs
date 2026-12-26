import { Check } from 'typebox/value';

const choice = (...values) => ({ type: typeof values[0] === 'number' ? 'integer' : 'string', enum: values });
const text = maxLength => ({ type: 'string', maxLength });
const array = (items, maxItems) => ({ type: 'array', items, ...(maxItems && { maxItems }) });
const pattern = (value, maxLength) => ({ ...text(maxLength), pattern: value });
const integer = maximum => ({ type: 'integer', minimum: 1, maximum });
const boolean = { type: 'boolean' };
const date = pattern('^(?!0000)[0-9]{4}-[0-9]{2}-[0-9]{2}$', 10);
const pathId = pattern('^[A-Za-z0-9][A-Za-z0-9._@+-]{0,127}$', 128);
const page = integer(100000);
const pageSize = { ...integer(200), default: 25 };
const displayCurrency = choice('original', 'CNY', 'EUR', 'GBP', 'USD');
const dates = ['startDate', 'endDate'];
const period = { startDate: date, endDate: date, displayCurrency };
const saleSources = choice('salesAnalysis', 'productAnalyzeMultiIndex');
const saleNames = 'netProfit netMargin units sales actualSales orders organicOrders adOrders impressions clicks ctr cvr adSpend cpc acos acoas refunds refundRate refundAmount returns returnRate'.split(' ');
const adNames = 'dailyBudget cost impressions clicks adOrders adSales ctr cvr acos cpc cpa roiOrRoas'.split(' ');
const shareNames = ['costShare', 'clicksShare', 'ordersShare'];
const direction = choice('asc', 'desc');
const workflowSubsets = ['adGroups', 'targets', 'searchTerms', 'placements'];
const subsetFields = ['name', 'text', 'targetText', 'matchKind', 'matchType', 'matchLabel', 'adGroupName', 'placement', 'bid', 'bidAdjustment',
  ...adNames.filter(name => name !== 'dailyBudget')];
const termWindowSorts = ['selected', 'd7', 'd14', 'd30'].flatMap(window =>
  ['clicks', 'cost', 'adSales', 'adOrders', 'cvr'].map(metric => `${window}.${metric}`));
const promotions = [2025, 2026].flatMap(year => ['prime-day', 'big-deal-days', 'black-friday'].map(name => `${name}-${year}`));
const schema = (properties, required = []) => ({ type: 'object', additionalProperties: false, properties, required });
const sort = (...fields) => schema({ field: choice(...fields), direction }, ['field']);
const filters = (maxItems, maxLength, names) => Object.fromEntries(names.map(name => [name, array(text(maxLength), maxItems)]));

export const domesticSkuQuantities = 'availableQuantity inventoryQuantity reservedQuantity reservedFCTransfer erpInboundWorking erpInboundWaitShipped inboundQuantity defectiveQuantity poQuantity purchaseQuantity plQuantity'.split(' ');
export const dailyLedgerQuantities = 'startingBalance endingBalance receipts customerShipments customerReturns vendorReturns warehouseTransfers found lost damaged disposed otherEvents unknownEvents inTransitBetweenWarehouses'.split(' ');
export const movementQuantities = ['quantity', 'reconciledQuantity', 'unreconciledQuantity'];

const stockPage = { page, pageSize: { ...choice(25, 50, 100, 200), default: 50 } };
const calendarPage = { page, pageSize: { ...choice(25, 50, 100), default: 25 } };
const reviewPage = { page, pageSize: { ...choice(25, 50, 100), default: 50 } };
const inventoryKeys = ['sourceAccount', 'warehouseId', 'sku', 'msku', 'asin', 'fnsku'];
const identitySchema = keys => schema(Object.fromEntries(keys.map(key => [key, { type: ['string', 'null'], maxLength: 200 }])));
const inventoryScope = { sourceAccount: text(200), text: text(200) };
const ledgerScope = { ...inventoryScope, ...stockPage, startDate: date, endDate: date, preset: text(64),
  exactIdentity: identitySchema([...inventoryKeys, 'country', 'disposition']),
  ...filters(200, 200, ['warehouseIds', 'countryIds', 'dispositionIds']),
};
const ledgerSort = 'reportDate country warehouseName warehouseId disposition sku asin msku fnsku productName sourceUpdatedAt'.split(' ');
const reviewScope = {
  ...reviewPage, terms: array({ type: 'string', description: 'At most 100 characters after trimming.' }, 50), marketIds: array(text(100), 200),
  productKeys: array(schema({
    sourceAccount: { ...text(100), minLength: 1 }, marketId: { type: ['string', 'null'], maxLength: 100 },
    asin: { ...text(100), minLength: 1 },
  }, ['sourceAccount', 'asin']), 20),
};
const reviewDates = { startDate: date, endDate: date };
const promotionStatuses = ['active', 'waiting', 'attention', 'draft', 'unknown'];

const optionalHistoryText = { type: ['string', 'null'] };
const historyDate = { anyOf: [date, { type: 'null' }], description: 'Required in rows mode.' };
const historySchema = siteFilters => schema({
  mode: { ...choice('scopes', 'rows'), description: 'Discover scope IDs or read rows for one discovered scope.' },
  sourceAccount: { type: 'string', minLength: 1, description: 'Exact source account.' },
  scopeId: { ...optionalHistoryText, description: 'Required in rows mode. Use the ID returned by scopes mode.' },
  startDate: historyDate, endDate: historyDate,
  sku: optionalHistoryText, msku: optionalHistoryText, asin: optionalHistoryText, fnsku: optionalHistoryText,
  ...siteFilters, page: { ...page, default: 1 }, pageSize: reviewPage.pageSize,
}, ['mode', 'sourceAccount']);
const inventoryHistorySchema = historySchema({ productId: optionalHistoryText, warehouseId: optionalHistoryText });
const historySchemas = {
  domestic_inventory_daily: inventoryHistorySchema,
  fba_inventory_age_daily: inventoryHistorySchema,
  buyer_voice_daily: historySchema({ marketId: optionalHistoryText }),
};

const batch2Routes = {
  domestic_inventory_skus: ['/api/inventory/domestic/skus', 'POST', 50],
  fba_daily_ledger: ['/api/inventory/fba/daily/query', 'POST', 50],
  fba_movements: ['/api/inventory/fba/movements/query', 'POST', 50],
  inventory_aging: ['/api/inventory/aging', 'GET'],
  promotion_calendar: ['/api/operations/promotion-calendar', 'GET', 25],
  after_sales_returns: ['/api/product-reviews/returns/query', 'POST', 50],
  after_sales_reviews: ['/api/product-reviews/reviews/query', 'POST', 50],
  after_sales_buyer_voice: ['/api/product-reviews/voc/query', 'POST', 50],
  domestic_inventory_daily: ['/api/inventory/domestic/history', 'POST', 50],
  fba_inventory_age_daily: ['/api/inventory/fba/age-history', 'POST', 50],
  buyer_voice_daily: ['/api/product-reviews/voc/history', 'POST', 50],
};

export const metricNames = { sales: saleNames, ads: adNames, shares: shareNames };

export const schemas = {
  ...historySchemas,
  sales: schema({ ...period, source: saleSources, page, pageSize, marketId: text(200), term: text(200),
    termField: choice('asin', 'sku'), preset: text(200), includeToday: boolean, comparisonEnabled: boolean,
    ...filters(200, 200, ['siteIds', 'shopIds', 'ownerIds', 'categoryIds', 'asinSkuTerms']),
    sort: sort('asin', 'sku', ...saleNames) }, [...dates, 'source']),
  order_time: schema({
    countryCodes: array(pattern('^ *[A-Za-z]{2} *$', 32)), excludePromotions: boolean, promotionIds: array(choice(...promotions)),
    compare: choice('none', 'previous', 'lastYear'), target: choice('all', 'asin', 'category'), value: text(200),
    periodMode: choice('week', 'month', 'year'), weeks: choice(4, 8, 12), from: text(7), to: text(7),
  }),
  ads_campaigns: schema({ ...period, page, pageSize, marketId: text(128),
    ...filters(100, 128, ['shopIds', 'siteIds', 'campaignIds', 'portfolioIds', 'ownerIds']),
    adType: choice('all', 'SP', 'SB', 'SD'), campaignState: choice('all', 'enabled', 'paused', 'archived'),
    targetingMode: choice('all', 'manual', 'automatic'), preset: text(200), campaignText: text(200),
    asinText: text(200), skuText: text(200), comparisonEnabled: boolean,
    sort: sort('name', 'state', 'servingStatus', ...adNames, ...shareNames) }, dates),
  ads_campaign_detail: schema({ ...period, marketId: pathId, campaignId: pathId,
    subset: choice('products', 'keywords', ...workflowSubsets),
    page: { ...page, description: 'Subset only.' },
    pageSize: { ...integer(200), description: 'Subset only. Products and keywords accept 1–200. Other subsets accept 25, 50 or 100.' },
    includeTrend: { ...boolean, description: 'Base route only.' },
    adGroupId: { ...text(128), description: 'Products, keywords, targets and searchTerms.' },
    targetId: { ...text(128), description: 'Products, keywords and searchTerms.' },
    targetFamily: { ...choice('keyword', 'productTarget'), description: 'Search terms only. Requires targetId and adGroupId.' },
    includeTermWindows: { ...boolean, description: 'Search terms only.' },
    aggregate: { ...boolean, description: 'Search terms only.' },
    sortField: { ...choice(...new Set([...adNames, ...subsetFields, ...termWindowSorts])), description: 'Subset only. Allowed fields depend on the subset.' },
    sortDirection: { ...direction, description: 'Subset only.' },
  }, [...dates, 'marketId', 'campaignId']),
  fba_transit: schema({ endDate: date, page, pageSize: { ...choice(25, 50, 100), default: 25 },
    region: choice('all', 'UK', 'EU'), mode: choice('all', 'truck', 'rail', 'sea'), windowDays: choice(30, 60) }),
  domestic_inventory_skus: schema({
    ...inventoryScope, ...stockPage, exactIdentity: identitySchema(inventoryKeys),
    ...filters(200, 200, ['warehouseIds', 'categoryIds', 'ownerIds']),
    stockPresence: choice('all', 'hasStock', 'zeroOrMissing'),
    sort: sort('sku', 'productName', 'warehouseCount', ...domesticSkuQuantities),
  }),
  fba_daily_ledger: schema({ ...ledgerScope, sort: sort(...ledgerSort, ...dailyLedgerQuantities) }, dates),
  fba_movements: schema({
    ...ledgerScope, ...filters(200, 200, ['eventTypes', 'referenceIds']), reconciliation: choice('all', 'unreconciled'),
    sort: sort(...ledgerSort, ...movementQuantities, 'eventType', 'reason', 'referenceId', 'fulfillmentCenter'),
  }, dates),
  inventory_aging: schema({ shop: choice('all', 'AZ01', 'AZ12'), region: choice('all', 'UK', 'EU') }),
  promotion_calendar: schema({
    ...calendarPage, month: { type: 'string', description: 'YYYY-MM, 1900–9998. Empty or omitted selects yesterday through 28 days from today.' },
    kind: choice('all', 'deal', 'coupon', 'prime', 'promotion'), sourceAccount: text(200), marketId: text(100), asin: text(100),
    statuses: { type: 'string', description: 'Comma-separated active, waiting, attention, draft or unknown values.' },
  }),
  after_sales_returns: schema({ ...reviewScope, ...reviewDates, returnReasons: array(text(100), 200),
    sort: sort('returnDate', 'purchaseDate', 'quantity') }),
  after_sales_reviews: schema({ ...reviewScope, ...reviewDates, stars: array(text(100), 200),
    sort: sort('reviewDate', 'star', 'helpfulNum', 'updateDate') }),
  after_sales_buyer_voice: schema({ ...reviewScope, healths: array(text(100), 200),
    sort: sort('ncxRate', 'ncxCount', 'orderCount', 'lastUpdate') }),
};

function invalid(message) {
  throw Object.assign(new Error(message), { code: 'INVALID_PARAMS' });
}

function validDate(value) {
  return Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}

function validateDetail({ subset, includeTrend, pageSize, sortField, adGroupId, targetId, targetFamily, ...params }) {
  if (!subset) {
    if ([params.page, pageSize, sortField, params.sortDirection, adGroupId, targetId, targetFamily,
      params.aggregate, params.includeTermWindows].some(value => value !== undefined)) invalid('Expected a campaign subset');
    return;
  }
  if (includeTrend !== undefined) invalid('Trend applies to the campaign header');
  const workflow = workflowSubsets.includes(subset);
  if (workflow && pageSize !== undefined && ![25, 50, 100].includes(pageSize)) invalid('Invalid workflow page size');
  const search = subset === 'searchTerms';
  if (sortField && !(workflow ? [...subsetFields, ...(search ? termWindowSorts : [])] : adNames).includes(sortField)) {
    invalid('Invalid subset sort field');
  }
  if (['adGroups', 'placements'].includes(subset) && adGroupId !== undefined ||
      workflow && !search && targetId !== undefined ||
      !search && [targetFamily, params.aggregate, params.includeTermWindows].some(value => value !== undefined) ||
      search && ((targetFamily === undefined) !== (targetId === undefined) || targetFamily && !adGroupId?.trim())) {
    invalid('Invalid subset scope');
  }
}

function validateBatch2(id, params) {
  const { sourceAccount, exactIdentity, startDate, endDate } = params;
  if (sourceAccount && exactIdentity?.sourceAccount && sourceAccount !== exactIdentity.sourceAccount) {
    invalid('Conflicting source accounts');
  }
  if (id === 'fba_daily_ledger' || id === 'fba_movements') {
    const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
    if (endDate >= today) invalid('Ledger dates must end before today in Asia/Shanghai');
  }
  if (id === 'after_sales_returns' || id === 'after_sales_reviews') {
    const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
    if ((startDate === undefined) !== (endDate === undefined) || endDate > today) invalid('Invalid after-sales date range');
  }
  if (params.terms?.some(term => !term.trim() || term.trim().length > 100)) invalid('Invalid search term length');
  if (id === 'promotion_calendar') {
    const { month, marketId, statuses } = params;
    const normalized = month?.trim();
    if (normalized && (!/^\d{4}-(0[1-9]|1[0-2])$/.test(normalized) ||
        Number(normalized.slice(0, 4)) < 1900 || Number(normalized.slice(0, 4)) > 9998)) invalid('Invalid promotion month');
    if (Boolean(sourceAccount) !== Boolean(marketId)) invalid('Promotion shop scope requires both sourceAccount and marketId');
    if (statuses !== undefined && statuses.split(',').some(status => !promotionStatuses.includes(status.trim()))) {
      invalid('Invalid promotion status');
    }
  }
}

function validateHistory(params) {
  const { mode, sourceAccount, scopeId, startDate, endDate, sku, msku, asin, fnsku, productId, warehouseId, marketId } = params;
  const blank = /^\p{White_Space}*$/u;
  const filters = [sku, msku, asin, fnsku, productId, warehouseId, marketId];
  if (blank.test(sourceAccount)) invalid('A source account is required');
  if (mode === 'scopes') {
    if ([scopeId, startDate, endDate, ...filters].some(value => value != null)) {
      invalid('Scope discovery accepts only account and paging');
    }
    return;
  }
  if (scopeId == null || blank.test(scopeId)) invalid('A scope ID is required');
  if (filters.some(value => value != null && blank.test(value))) invalid('Invalid exact history filter');
  const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
  if (!validDate(startDate) || !validDate(endDate) || endDate < startDate || endDate > today ||
      Date.parse(endDate) - Date.parse(startDate) > 30 * 86400000) {
    invalid('Use an inclusive ISO date range of up to 31 Shanghai days through today');
  }
}

function validate(id, params) {
  if (!Check(schemas[id], params)) invalid('Invalid catalog arguments');
  if (Object.hasOwn(historySchemas, id)) {
    validateHistory(params);
    return;
  }
  for (const key of dates) {
    if (params[key] !== undefined && !validDate(params[key])) invalid('Invalid report date');
  }
  if (params.startDate && (params.endDate < params.startDate ||
      Date.parse(params.endDate) - Date.parse(params.startDate) > 365 * 86400000)) invalid('Invalid report period');
  if (Object.hasOwn(batch2Routes, id)) validateBatch2(id, params);
  if (id === 'sales') {
    const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
    if (params.endDate > today || params.endDate === today && !params.includeToday) invalid('Date scope conflicts with includeToday');
    if (params.term !== undefined && params.asinSkuTerms !== undefined) invalid('Choose one sales term filter');
  }
  if (params.marketId !== undefined && params.siteIds !== undefined) invalid('Choose marketId or siteIds');
  if (id === 'ads_campaign_detail') validateDetail(params);
  if (id === 'order_time') {
    const { periodMode = 'week', weeks, from, to, target = 'all', value = '' } = params;
    const bound = periodMode === 'month' ? /^(?!0000)\d{4}-(0[1-9]|1[0-2])$/ : /^(?!0000)\d{4}$/;
    if (periodMode === 'week' ? weeks === undefined : !bound.test(from) || !bound.test(to) || from > to) {
      invalid('Invalid order-time period');
    }
    if (target === 'asin' && !/^[A-Za-z0-9]{10}$/.test(value.trim()) ||
        target === 'category' && !value.trim()) invalid('Invalid order-time target');
  }
}

function requestFor(id, params) {
  if (Object.hasOwn(batch2Routes, id)) {
    const [path, method] = batch2Routes[id];
    return [path, method, params];
  }
  if (id === 'fba_transit') return ['/api/fba-transit', 'GET', { pageSize: 25, ...params }];
  if (id === 'ads_campaign_detail') {
    const { marketId, campaignId, subset, ...query } = params;
    const path = `/api/ads/campaigns/${encodeURIComponent(marketId)}/${encodeURIComponent(campaignId)}`;
    return [subset ? `${path}/${subset}` : path, 'GET', query];
  }
  if (id === 'order_time') return ['/api/sales/order-time/query', 'POST', params];
  const { marketId, ...body } = params;
  if (marketId !== undefined) body.siteIds = [marketId];
  if (id === 'sales') {
    const { term, ...query } = body;
    if (term !== undefined) query.asinSkuTerms = [term];
    return [`/api/sales/${query.source}/query`, 'POST', { pageSize: 25, ...query }];
  }
  return ['/api/ads/campaigns/query', 'POST', { pageSize: 25, ...body }];
}

function projectionTree(paths) {
  const root = new Map();
  for (const path of paths) {
    let node = root;
    for (const part of path.replaceAll('[]', '.[]').split('.')) {
      if (!node.has(part)) node.set(part, new Map());
      node = node.get(part);
    }
  }
  return root;
}

function project(data, tree, { id, params, cookie, localKey }) {
  const result = { truncated: false, missingEvidence: false };
  const secret = cookie.slice('yfn_admin_session='.length);
  const history = Object.hasOwn(historySchemas, id);
  const optionalComparisons = id === 'order_time' && (params.compare === undefined || params.compare === 'none')
    ? [tree.get('comparison'), tree.get('sites')?.get('[]')?.get('comparison')]
    : [];
  function scalar(value) {
    if (typeof value !== 'string') {
      if (value === null) result.missingEvidence = true;
      return Number.isFinite(value) || typeof value === 'boolean' ? value : null;
    }
    if (value.includes(secret) || value.includes(localKey) ||
        /yfn_admin_session|x-yfn-local-key|https?:\/\/|[\x00-\x1f]/i.test(value)) {
      result.truncated = true;
      result.missingEvidence = true;
      return null;
    }
    if (value.length > 200) {
      result.truncated = true;
      return value.slice(0, 200);
    }
    return value;
  }
  function visit(value, node, key) {
    if (value === null && optionalComparisons.includes(node)) return null;
    if (history && value === null && (key === 'unavailableReason' ||
        params.mode === 'scopes' && ['asOf', 'lastPublishedAt', 'coverage'].includes(key))) return null;
    if (value === null || !node.size) return scalar(value);
    if (node.has('[]')) {
      if (!Array.isArray(value)) return [];
      const max = key === 'rows' ? params.pageSize ?? batch2Routes[id]?.[2] ?? (id === 'ads_campaign_detail' ? 50 : 25) : 366;
      if (value.length > max) result.truncated = true;
      return value.slice(0, max).map(item => visit(item, node.get('[]')));
    }
    if (node.has('*')) {
      const pairs = Object.entries(value);
      if (pairs.length > 200) result.truncated = true;
      return Object.fromEntries(pairs.slice(0, 200).flatMap(([name, item]) =>
        scalar(name) === name ? [[name, visit(item, node.get('*'))]] : []));
    }
    return Object.fromEntries([...node].filter(([name]) => Object.hasOwn(value, name))
      .map(([name, child]) => [name, visit(value[name], child, name)]));
  }
  Object.assign(result, visit(data, tree));
  const hasHeaderItem = id === 'ads_campaign_detail' && params.subset === undefined &&
    result.rows?.length === 0 && result.item != null;
  if ((result.page ?? result.queryEcho?.page ?? params.page) > 1 ||
      Array.isArray(result.rows) && (result.total ?? result.totalGroups) > (hasHeaderItem ? 1 : result.rows.length)) {
    result.truncated = true;
  }
  if (result.completeness && result.completeness !== 'complete') result.missingEvidence = true;
  if (Buffer.byteLength(JSON.stringify(result)) > 512 * 1024) return { truncated: true, missingEvidence: true };
  return result;
}

export async function readCatalogQuery(id, params, dataset, paths, { cookie, localKey, signal, fetchImpl = fetch }) {
  validate(id, params);
  if (typeof cookie !== 'string' || !/^yfn_admin_session=[a-fA-F0-9]{64}$/.test(cookie) ||
      typeof localKey !== 'string' || !/^[\x21-\x7e]{1,512}$/.test(localKey)) throw new Error('Invalid credentials');
  const [path, method, body] = requestFor(id, params);
  const url = new URL(path, 'http://127.0.0.1:5080');
  const headers = { Cookie: cookie, 'X-Yfn-Local-Key': localKey };
  const options = { method, headers, signal, redirect: 'error' };
  if (method === 'POST') {
    headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  } else {
    for (const [key, value] of Object.entries(body)) url.searchParams.set(key, value);
  }
  let response;
  try {
    signal?.throwIfAborted();
    response = await fetchImpl(url.href, options);
    if (!response.ok || response.redirected) {
      await response.body?.cancel();
      throw new Error();
    }
    const chunks = [];
    let bytes = 0;
    for await (const chunk of response.body) {
      signal?.throwIfAborted();
      bytes += chunk.byteLength;
      if (bytes > 2 * 1024 * 1024) return { truncated: true, missingEvidence: true };
      chunks.push(chunk);
    }
    signal?.throwIfAborted();
    const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    const tree = projectionTree([...paths, ...dataset.fields.map(field => field.id)]);
    return project(data, tree, { id, params, cookie, localKey });
  } catch {
    if (signal?.aborted) throw new DOMException('Request cancelled', 'AbortError');
    if (response?.status === 401 || response?.status === 403) throw new Error('Authentication required');
    throw new Error('Business data unavailable');
  }
}
