import { invalid } from './errors.mjs';

const text = { type: 'string', maxLength: 200 };
const id = { ...text, minLength: 1 };
const date = { type: 'string', format: 'date' };
const bool = { type: 'boolean' };
const integer = (minimum, maximum) => ({ type: 'integer', minimum, maximum });
const choice = (...values) => ({ type: 'string', enum: values });
const list = (items = id) => ({ type: 'array', items, maxItems: 50 });
const object = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const currency = choice('original', 'CNY', 'EUR', 'GBP', 'USD');
const paging = { page: integer(1, 100000), pageSize: integer(1, 50) };
const fixedPaging = { ...paging, pageSize: { type: 'integer', enum: [25, 50] } };
const sort = object({ field: id, direction: choice('asc', 'desc') }, ['field', 'direction']);
const dates = { startDate: date, endDate: date };
const scope = { sourceAccount: id, marketId: id, endDate: date, displayCurrency: currency };
const scopeRequired = ['sourceAccount', 'marketId', 'endDate'];
const drill = { ...scope, asin: id, level: choice('campaign', 'adGroup', 'target', 'searchTerm'), adType: choice('all', 'SP', 'SB', 'SD'), campaignId: id, adGroupId: id, targetFamily: choice('all', 'keyword', 'productTarget'), targetId: id };
const ads = { ...dates, ...paging, preset: text, adType: choice('all', 'SP', 'SB', 'SD'), campaignState: choice('all', 'enabled', 'paused', 'archived'), targetingMode: choice('all', 'manual', 'automatic'), shopIds: list(), siteIds: list(), campaignText: text, campaignIds: list(), portfolioIds: list(), ownerIds: list(), asinText: text, skuText: text, displayCurrency: currency, comparisonEnabled: bool, sort };
const campaign = { ...dates, marketId: id, campaignId: id, displayCurrency: currency };
const campaignRequired = ['marketId', 'campaignId', 'startDate', 'endDate'];
const campaignRows = { ...campaign, ...fixedPaging, adGroupId: id, targetFamily: choice('keyword', 'productTarget', 'all'), targetId: id, sortField: id, sortDirection: choice('asc', 'desc'), aggregate: bool };
const exactIdentity = object(Object.fromEntries(['sourceAccount', 'warehouseId', 'sku', 'msku', 'asin', 'fnsku', 'country', 'disposition'].map(k => [k, id])));
const stock = { ...fixedPaging, exactIdentity, sourceAccount: id, warehouseIds: list(), categoryIds: list(), ownerIds: list(), text, stockPresence: choice('all', 'hasStock', 'zeroOrMissing'), sort };
const review = { ...fixedPaging, ...dates, terms: list(), marketIds: list(), stars: list(), returnReasons: list(), healths: list(), productKeys: list(object({ sourceAccount: id, marketId: id, asin: id }, ['sourceAccount', 'asin'])), sort };
const envelope = 'rows count total page pageSize totals comparison queryEcho source grain currency asOf lastPublishedAt completeness coverage warnings unavailableReason conversion sourceCoverage scope sourcesLatest periodComparison item dataVersion batchIds comparisonCohort processedAt';
const diagnostic = 'queryEcho generatedAt businessDate endDate source publication windows coverage completeness conversion warnings identity performance trend30 stock advertising profitBridge findings rows total truncated summary nodes tables loss cohort';
const entries = [];
function add(name, domain, path, method, properties, required = [], fields = envelope, note = '', defaults = {}) {
  entries.push(Object.freeze({ name, domain, path, method, parameters: object(properties, required), fields: fields.split(' '), note, defaults, timeoutMs: domain === 'advertising' || domain === 'diagnostics' ? 45000 : 30000 }));
}
const get = (name, domain, path, props = {}, required = [], fields = envelope, note = '', defaults = {}) => add(name, domain, path, 'GET', props, required, fields, note, defaults);
const post = (name, domain, path, props, required = [], fields = envelope, note = '', defaults = {}) => add(name, domain, path, 'POST', props, required, fields, note, defaults);
get('sales_options', 'sales', '/api/sales/options', {}, [], 'sites shops owners categories conversion asOf', 'IDs are published market IDs, not country codes. Resolve names here; ambiguity must be clarified.');
for (const source of ['salesAnalysis', 'productAnalyzeMultiIndex']) post(`sales_${source}`, 'sales', `/api/sales/${source}/query`, { ...dates, ...paging, source: choice(source), preset: choice('custom'), includeToday: bool, siteIds: list(), shopIds: list(), ownerIds: list(), categoryIds: list(), termField: choice('asin', 'sku'), asinSkuTerms: list(), displayCurrency: currency, comparisonEnabled: bool, sort }, [], envelope, 'Full-scope backend totals, grouped by disjoint original currencies. units=pieces; never sum page rows as totals or merge sources. Dates omitted together mean Shanghai yesterday. Null is unknown. salesAnalysis grain=asin; productAnalyzeMultiIndex grain=source.', { source, preset: 'custom', includeToday: false, displayCurrency: 'original', sort: { field: 'units', direction: 'desc' }, page: 1, pageSize: 50 });
get('ads_options', 'advertising', '/api/ads/options', {}, [], 'shops sites portfolios owners adTypes campaignStates targetingModes conversion asOf');
for (const part of ['overview', 'campaigns', 'categories']) post(`ads_${part}`, 'advertising', `/api/ads/${part}/query`, ads, ['startDate', 'endDate'], envelope, 'Keep source/currency/campaign identity. Do not add hierarchical totals or allocate shared campaigns to one ASIN.', { displayCurrency: 'original', page: 1, pageSize: 50 });
post('ads_category_campaigns', 'advertising', '/api/ads/categories/{category}/campaigns/query', { ...ads, category: id }, ['category', 'startDate', 'endDate']);
post('ads_sections', 'advertising', '/api/ads/campaigns/sections/query', ads, ['startDate', 'endDate']);
get('ads_detail', 'advertising', '/api/ads/campaigns/{marketId}/{campaignId}', campaign, campaignRequired);
for (const subset of ['adGroups', 'products', 'keywords', 'targets', 'searchTerms', 'placements']) get(`ads_${subset}`, 'advertising', `/api/ads/campaigns/{marketId}/{campaignId}/${subset}`, campaignRows, campaignRequired, envelope, 'Copy exact market/campaign/group/target family and IDs from preceding evidence. Source rows are not a single-ASIN profit attribution.', { page: 1, pageSize: 50 });
get('ads_windows', 'advertising', '/api/ads/campaigns/{marketId}/{campaignId}/searchTerms/windows', campaignRows, campaignRequired);
get('ads_budget', 'advertising', '/api/ads/campaigns/{marketId}/{campaignId}/budget-usage', { ...campaign, comparison: bool }, campaignRequired, `${envelope} identity periods current previous daily summary methodology`, 'Published budget evidence, not live remaining budget; missing paired days remain missing.');
get('ads_usage', 'advertising', '/api/ads/campaigns/{marketId}/{campaignId}/usage-evidence', Object.fromEntries(Object.entries(campaign).filter(([k]) => k !== 'displayCurrency')), campaignRequired);
const terms = { ...dates, ...paging, preset: text, shopIds: list(), siteIds: list(), marketId: id, campaignId: id, keywordText: text, kind: choice('targets', 'searchTerms'), groupKey: id, sort, selectedAsin: id, identityMode: choice('separate', 'merged'), aggregate: bool, windows: list(choice('d7', 'd14', 'd30')), displayCurrency: currency };
for (const part of ['groups', 'items']) post(`ads_term_${part}`, 'advertising', `/api/ads/terms/${part}/query`, terms, ['startDate', 'endDate'], `${envelope} asinScope identityMode windows`);
get('fba_options', 'inventory', '/api/inventory/fba/options', {}, [], 'modes regions countries warehouses categories owners dispositions eventTypes reconciliation asOf sources sourceAccounts');
post('fba_current', 'inventory', '/api/inventory/fba/current/query', { ...stock, regionIds: list() }, [], `${envelope} publication publications columns fieldAvailability`, 'Current regional snapshot, not historical balance; shared EU inventory must not be multiplied by sites.');
for (const mode of ['daily', 'movements']) post(`fba_${mode}`, 'inventory', `/api/inventory/fba/${mode}/query`, { ...paging, pageSize: fixedPaging.pageSize, ...dates, sourceAccount: id, exactIdentity, countryIds: list(), warehouseIds: list(), dispositionIds: list(), text, sort, ...(mode === 'movements' ? { eventTypes: list(), referenceIds: list(), reconciliation: choice('all', 'unreconciled') } : {}) }, ['startDate', 'endDate'], `${envelope} publications columns fieldAvailability`, 'Ledger event country is not an invented warehouse region. Preserve exact event identity.');
get('fba_distribution_options', 'inventory', '/api/inventory/fba/distribution/options', {}, [], 'scopes generatedAt warnings');
get('fba_distribution', 'inventory', '/api/inventory/fba/distribution/query', { ...fixedPaging, sourceAccount: id, warehouseId: id, text }, ['sourceAccount', 'warehouseId'], 'scope queryEcho rows totalRows totals state warnings generatedAt', 'Latest confirmed country stock, not sum of repeated ledger events.');
get('fba_distribution_detail', 'inventory', '/api/inventory/fba/distribution/detail', { sourceAccount: id, warehouseId: id, key: id, snapshotVersion: id }, ['sourceAccount', 'warehouseId', 'key', 'snapshotVersion'], 'scope queryEcho identity ledger movements reconciliation movementCoverage totalMovementRows movementsTruncated warnings generatedAt');
get('inventory_aging', 'inventory', '/api/inventory/aging', { shop: choice('all', 'AZ01', 'AZ12'), region: choice('all', 'UK', 'EU') }, [], 'queryEcho currency unit asOf completeness rowCount warnings quality summary buckets categories', 'Aging snapshot; preserve its date and coverage.');
get('domestic_options', 'inventory', '/api/inventory/domestic/options', {}, [], 'warehouses categories owners sourceAccounts sources asOf');
for (const part of ['query', 'skus']) post(`domestic_${part}`, 'inventory', `/api/inventory/domestic/${part}`, stock, [], `${envelope} publications columns fieldAvailability`, 'Domestic warehouse balances are distinct measures; do not add available/reserved/inbound together.');
get('fba_transit', 'inventory', '/api/fba-transit', { ...fixedPaging, endDate: date, region: choice('all', 'UK', 'EU'), mode: choice('all', 'truck', 'rail', 'sea'), windowDays: { type: 'integer', enum: [30, 60] } }, [], 'queryEcho definition summary rows total quality freshness warnings');
post('overview', 'diagnostics', '/api/overview/query', { ...dates, preset: text, includeToday: bool, displayCurrency: currency, siteIds: list() }, ['startDate', 'endDate'], envelope);
get('anomalies', 'diagnostics', '/api/overview/anomalies', { ...paging, section: text, region: text, asin: text, rule: text }, [], `${envelope} sections period rules summary generatedAt`, 'Existing backend rules only; current stock versus completed sales windows.');
get('diagnostic_options', 'diagnostics', '/api/business-diagnostics/options', {}, [], 'shops currencies businessDate defaultEndDate timeZone');
for (const [prefix, root] of [['diagnostic', 'business-diagnostics'], ['review', 'daily-review']]) {
  get(`${prefix}_dashboard`, 'diagnostics', `/api/${root}/${prefix === 'review' ? 'screening' : 'dashboard'}`, scope, scopeRequired, diagnostic);
  get(`${prefix}_asin`, 'diagnostics', `/api/${root}/asin`, { ...scope, asin: id }, [...scopeRequired, 'asin'], diagnostic);
  get(`${prefix}_advertising`, 'diagnostics', `/api/${root}/advertising`, { ...drill, ...(prefix === 'diagnostic' ? paging : {}) }, [...scopeRequired, 'asin', 'level'], `${diagnostic} parent children count page pageSize totals`);
}
get('shops', 'products', '/api/shops', { ...paging, text, country: text, authorizationState: text });
get('listing_options', 'products', '/api/listings/options', {}, [], 'sites shops owners statuses asOf conversion');
get('listings', 'products', '/api/listings', { ...paging, text, asin: text, sku: text, owner: text, status: text, siteId: id, displayCurrency: currency });
get('reviews_options', 'products', '/api/product-reviews/options', {}, [], 'markets returnReasons healths sources asOf processedAsOf');
for (const source of ['reviews', 'returns', 'voc']) post(`products_${source}`, 'products', `/api/product-reviews/${source}/query`, review, [], `${envelope} publications fieldAvailability columns processedAsOf`, 'Separate sources: never merge reviews, return orders and voice snapshots. No raw capture payloads.');
get('operations_options', 'market', '/api/operations/options', {}, [], 'projects sites modules providers metricFamilies maxActiveKeywords weeksWindow businessTimeZone businessDate asOf');
post('market_traffic', 'market', '/api/operations/market-traffic/query', { projectId: id, siteCode: id, keywordIds: list(), weeks: integer(1, 12) }, ['projectId', 'siteCode', 'keywordIds'], 'queryEcho source grain providerId interfaceId metric metricFamilies series state unavailableReason warnings coverage asOf', 'Stored source weeks only. External estimates are not own-shop sales.');
get('top100_snapshots', 'market', '/api/operations/top100/snapshots', { projectId: id, siteCode: id, categoryConfigId: id, providerId: id, date, from: date, to: date, limit: integer(1, 50), offset: integer(0, 100000) }, ['projectId'], 'snapshots limit offset hasMore queryEcho businessTimeZone businessDate asOf', 'Stored published snapshots. No refresh.', { limit: 50 });
get('top100_snapshot', 'market', '/api/operations/top100/snapshots/{snapshotId}', { snapshotId: id }, ['snapshotId'], 'snapshot', 'Stored snapshot; products may be explicitly truncated at 50.');
get('keyword_ranks', 'market', '/api/operations/keyword-monitoring/ranks', { projectId: id, siteCode: id, keyword: id, position: choice('or', 'v'), ...dates, providerId: id }, ['projectId', 'siteCode', 'keyword', 'startDate', 'endDate'], 'projectId siteCode keyword position providerId asins dates naturalFailures range rows pairStates productImages', 'At most30 days. Returned observation dates are not collection timestamps.');
get('competitor_products', 'market', '/api/operations/competitor-monitoring/products', { projectId: id, siteCode: id, date }, ['projectId', 'siteCode', 'date'], 'projectId siteCode date businessDate items', 'Stored date-exact products, never recollect or substitute adjacent dates.');
get('promotions', 'market', '/api/operations/promotion-calendar', { ...fixedPaging, month: text, kind: text, sourceAccount: text, marketId: text, asin: text, statuses: text }, [], `${envelope} summary calendar`);
get('goal_options', 'goals', '/api/performance-goals/options', {}, [], 'years people currency businessTimeZone businessDate lastElapsedDay today currentYear currentQuarter currentMonth yearRange observedOwnerIdentities goalFields limits notes');
for (const part of ['roster', 'plan']) get(`goal_${part}`, 'goals', `/api/performance-goals/${part}/{year}`, { year: integer(2000, 2100) }, ['year'], 'year currency businessTimeZone businessDate lastElapsedDay people directory team limits notes');
get('goal_dashboard', 'goals', '/api/performance-goals/dashboard', { year: integer(2000, 2100), quarter: integer(1, 4), month: integer(1, 12), personIds: list(), from: date, to: date }, [], 'scope actualScope people team conversion warnings notes currency source generatedAt', 'CNY only, exact historical owner/source identities and month FX. Missing actuals are not zero.');
get('personnel_months', 'goals', '/api/sales-personnel/months', {}, [], 'months revision targetGroup');
get('personnel_rows', 'goals', '/api/sales-personnel/rows', { month: text }, ['month'], 'month previousMonth revision targetGroup rows totalRows', 'Business assignment only. No imports, writes or private credentials.');

export const WORKBENCH_OPERATIONS = Object.freeze(Object.fromEntries(entries.map(item => [item.name, item])));
export function shanghaiYesterday(now = new Date()) {
  return new Date(now.getTime() + 8 * 3600000 - 86400000).toISOString().slice(0, 10);
}
function validate(value, schema, path) {
  if (schema.enum && !schema.enum.includes(value)) invalid(`${path}不在允许值内。`);
  if (schema.type === 'object') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) invalid(`${path}必须为对象。`);
    for (const key of Object.keys(value)) { if (!Object.hasOwn(schema.properties, key)) invalid(`${path}.${key}不在白名单。`); validate(value[key], schema.properties[key], `${path}.${key}`); }
    for (const key of schema.required) if (!Object.hasOwn(value, key)) invalid(`${path}.${key}必填。`);
  } else if (schema.type === 'array') {
    if (!Array.isArray(value) || value.length > schema.maxItems) invalid(`${path}列表超限。`);
    value.forEach((v, i) => validate(v, schema.items, `${path}[${i}]`));
  } else if (schema.type === 'integer') {
    if (!Number.isSafeInteger(value) || value < (schema.minimum ?? -Infinity) || value > (schema.maximum ?? Infinity)) invalid(`${path}整数超出范围。`);
  } else if (schema.type === 'boolean') { if (typeof value !== 'boolean') invalid(`${path}必须为布尔值。`); }
  else if (typeof value !== 'string' || value.length > (schema.maxLength ?? 200) || value.length < (schema.minLength ?? 0) || /[\u0000-\u001f]/.test(value)) invalid(`${path}文本无效。`);
  if (schema.format === 'date' && (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value)) invalid(`${path}日期无效。`);
}
export function prepareOperation(name, input = {}, now = new Date()) {
  if (!Object.hasOwn(WORKBENCH_OPERATIONS, name)) invalid('未知工作台只读操作。');
  const operation = WORKBENCH_OPERATIONS[name];
  validate(input, operation.parameters, name);
  const query = { ...operation.defaults, ...structuredClone(input) };
  if (name.startsWith('sales_') && name !== 'sales_options') {
    if (!query.startDate && !query.endDate) query.startDate = query.endDate = shanghaiYesterday(now);
    if (!query.startDate || !query.endDate) invalid('销售起止日期必须同时提供。');
  }
  if (query.startDate && query.endDate) {
    const days = (Date.parse(query.endDate) - Date.parse(query.startDate)) / 86400000;
    if (days < 0 || days > (name === 'keyword_ranks' ? 29 : 366)) invalid('日期范围超限。');
  }
  if (operation.parameters.properties.pageSize) { query.page ??= 1; query.pageSize ??= 50; }
  let path = operation.path;
  for (const match of operation.path.matchAll(/\{(\w+)\}/g)) {
    const value = String(query[match[1]]);
    if (/[\\/]/.test(value) || value === '.' || value === '..') invalid('路径身份无效。');
    path = path.replace(match[0], encodeURIComponent(value));
    delete query[match[1]];
  }
  return { operation, path, query, scope: { ...operation.defaults, ...structuredClone(input), ...query } };
}
