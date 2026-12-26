import { callTool, tools, validateToolArgs } from './queries.mjs';
import { catalogBatch2A } from './catalog-batch2a.mjs';
import { catalogBatch2B } from './catalog-batch2b.mjs';
import { readCatalogQuery } from './catalog-queries.mjs';

const COUNT = 'count';
const MONEY = 'money';
const RATIO = 'ratio';
const DAYS = 'days';
const QUANTITY = 'by-row unit';
const UNVERIFIED = 'unverified';

function fieldsAt(prefix, unit, definitions) {
  return Object.entries(definitions).map(([name, meaning]) => ({
    id: prefix ? `${prefix}.${name}` : name, meaning, unit, summable: false,
  }));
}

const pageFields = fieldsAt('', COUNT, {
  page: 'One-based page number',
  pageSize: 'Requested maximum rows per page',
  total: 'Matching rows before paging',
  count: 'Matching rows before paging (published count alias)',
});
const coverage = {
  coveredDays: 'Days with published coverage',
  presentDays: 'Days with present evidence',
  expectedDays: 'Days expected in the window',
};
const coverageFields = fieldsAt('coverage', DAYS, coverage);

// SalesQueries.Values, OverviewQueries' period totals, and AdvertisingQueries.CurrencyTotals.
const salesCounts = {
  units: 'Units sold', orders: 'Orders', organicOrders: 'Orders less ad-attributed orders',
  adOrders: 'Ad-attributed orders', impressions: 'Ad impressions', clicks: 'Ad clicks',
  refunds: 'Refund count', returns: 'Return count',
};
const salesMoney = {
  sales: 'Reported sales amount', actualSales: 'Actual sales amount', netProfit: 'Net profit',
  adSpend: 'Absolute ad spend', refundAmount: 'Refund amount',
};
const salesRatios = {
  netMargin: 'Net profit divided by sales', ctr: 'Clicks divided by impressions',
  cvr: 'Ad-attributed orders divided by clicks', acos: 'Ad spend divided by ad-attributed sales',
  acoas: 'Ad spend divided by total sales', refundRate: 'Refunds divided by orders',
  returnRate: 'Returns divided by orders',
};
const metricFields = (collection, fields, sourcePath) => fields.map(([name, unit, meaning, summable]) => ({
  id: `${collection}[].metrics.${name}.value`, meaning, unit, summable,
  currencyPath: sourcePath ? 'identity.currency' : 'currency',
  ...(sourcePath && { sourcePath }),
}));

function metrics(unit, definitions, summable) {
  return Object.entries(definitions).map(([name, meaning]) => [name, unit, meaning, summable]);
}

const overviewMetrics = [
  ...metrics(COUNT, { units: salesCounts.units, orders: salesCounts.orders }, true),
  ...metrics(MONEY, { sales: salesMoney.sales, actualSales: salesMoney.actualSales, netProfit: salesMoney.netProfit }, true),
  ...metrics(RATIO, { netMargin: salesRatios.netMargin }, false),
];
const salesMetrics = [
  ...metrics(COUNT, salesCounts, true),
  ...metrics(MONEY, salesMoney, true),
  ...metrics(RATIO, salesRatios, false),
  ['cpc', MONEY, 'Average ad spend per click', false],
];
const adMetrics = [
  ...metrics(COUNT, { impressions: salesCounts.impressions, clicks: salesCounts.clicks, adOrders: salesCounts.adOrders }, true),
  ...metrics(MONEY, { cost: 'Advertising cost', adSales: 'Ad-attributed sales amount' }, true),
  ...metrics(MONEY, { dailyBudget: 'Daily campaign budget as of the period end', cpc: 'Average cost per click',
    cpa: 'Average cost per ad-attributed order' }, false),
  ...metrics(RATIO, { ctr: salesRatios.ctr, cvr: salesRatios.cvr, acos: salesRatios.acos,
    roiOrRoas: 'Ad-attributed sales divided by cost' }, false),
];

// Current stock fields follow the backend's independent source balances.
const domestic = {
  availableQuantity: 'Available stock', inventoryQuantity: 'Inventory balance',
  reservedQuantity: 'Reserved stock', reservedFCTransfer: 'Stock reserved for fulfilment-centre transfers',
  erpInboundWorking: 'ERP inbound working balance', erpInboundWaitShipped: 'ERP inbound awaiting shipment',
  inboundQuantity: 'Inbound stock', defectiveQuantity: 'Defective stock',
  plQuantity: 'Plan quantity', poQuantity: 'Order quantity', purchaseQuantity: 'Purchase quantity',
};
const fba = {
  available: 'Available stock', inbound: 'Inbound stock', reserved: 'Reserved stock',
  fcTransfer: 'Fulfilment-centre transfer balance', erpAwaitingOut: 'ERP stock awaiting outbound processing',
  erpAwaitingShipment: 'ERP stock awaiting shipment', onHand: 'On-hand stock', unsellable: 'Unsellable stock',
  erpInboundShipped: 'ERP inbound shipped balance', erpInboundReceiving: 'ERP inbound receiving balance',
  fcProcessing: 'Fulfilment-centre processing balance', customerOrders: 'Stock reserved for customer orders',
  goodAvailable: 'Available good stock',
};
function inventoryTotals(kind, definitions) {
  const block = `inventory.${kind}`;
  const totals = (prefix) => Object.entries(definitions).map(([name, meaning]) => ({
    id: `${prefix}.totals.${name}.value`, unit: QUANTITY, meaning, summable: false,
  }));
  return [
    ...fieldsAt(block, COUNT, { rows: 'Rows contributing to the inventory block', unitVariants: 'Distinct units' }),
    ...totals(block),
    ...fieldsAt(`${block}.byUnit[]`, COUNT, { rows: 'Rows contributing in the given unit' }),
    ...totals(`${block}.byUnit[]`),
  ];
}

const riskFields = [
  ...fieldsAt('summary', COUNT, {
    assessedAsins: 'ASINs assessed', unassessableAsins: 'ASINs without enough evidence for assessment',
  }),
  ...fieldsAt('summary.issueGroups[]', COUNT, { asinCount: 'ASINs in the issue group' }),
  ...fieldsAt('risks[]', COUNT, { score: 'Sum of confirmed finding severity ranks',
    available: 'Available units in the current regional stock snapshot' }),
  ...[
    ...fieldsAt('risks[]', COUNT, { units7: 'Units sold in seven days', clicks7: 'Ad clicks in seven days' }),
    ...fieldsAt('risks[]', MONEY, { netProfit7: 'Seven-day net profit', sales7: 'Seven-day sales',
      adSpend7: 'Seven-day ad spend' }),
  ].map(field => ({ ...field, sumReason: UNVERIFIED })),
  ...fieldsAt('risks[]', RATIO, { netMargin7: 'Seven-day net margin' }),
  ...fieldsAt('risks[]', DAYS, { sellableDays: 'Estimated days of sellable stock' }),
];

const asinPerformance = ['d7', 'd14', 'd30'].flatMap(window => {
  const prefix = `performance.${window}`;
  return [
    ...fieldsAt(`${prefix}.window`, DAYS, { days: 'Inclusive length of the window' }),
    ...fieldsAt(`${prefix}.metrics`, COUNT, {
      units: salesCounts.units, orders: salesCounts.orders, clicks: salesCounts.clicks,
      impressions: salesCounts.impressions, adOrders: salesCounts.adOrders,
      refunds: salesCounts.refunds, returns: salesCounts.returns,
    }),
    ...fieldsAt(`${prefix}.metrics`, MONEY, { ...salesMoney, adSales: 'Ad-attributed sales amount' }),
    ...fieldsAt(`${prefix}.metrics.ratios`, RATIO, {
      netMargin: salesRatios.netMargin, acos: salesRatios.acos, adCostOfSales: salesRatios.acoas,
      ctr: salesRatios.ctr, cvr: salesRatios.cvr, refundRate: salesRatios.refundRate, returnRate: salesRatios.returnRate,
    }),
    ...fieldsAt(`${prefix}.metrics.ratios`, MONEY, { cpc: 'Average ad spend per click',
      cpa: 'Average ad spend per ad-attributed order', realizedSalesPerUnit: 'Realized sales per unit',
      netProfitPerUnit: 'Net profit per unit', adSpendPerUnit: 'Ad spend per unit' }),
    ...fieldsAt(`${prefix}.metrics.coverage`, DAYS, { expectedDays: coverage.expectedDays, presentDays: coverage.presentDays }),
  ];
});

const asinProfit = [
  ...fieldsAt('profitDiagnosis', MONEY, { netProfit: 'Recent net profit', adSpend: 'Recent ad spend',
    profitBeforeAds: 'Recent profit before advertising', netProfitPerUnit: 'Net profit per unit',
    profitBeforeAdsPerUnit: 'Profit before advertising per unit' }),
  ...fieldsAt('profitDiagnosis', RATIO, { adSpendShare: 'Ad spend divided by positive sales' }),
  ...fieldsAt('profitDiagnosis.window', DAYS, { days: 'Recent window length' }),
  ...fieldsAt('profitDiagnosis.baselineWindow', DAYS, { days: 'Baseline window length' }),
  ...Object.entries({ netProfit: 'net profit', profitBeforeAds: 'profit before advertising',
    adSpend: 'ad spend', realizedSalesPerUnit: 'realized sales per unit', refundAmount: 'refund amount' })
    .flatMap(([key, meaning]) => {
      const prefix = `profitDiagnosis.changes.${key}`;
      return [
        ...fieldsAt(prefix, MONEY, { current: `Recent ${meaning}`, previous: `Baseline ${meaning}`,
          delta: `Recent minus baseline ${meaning}` }),
        ...fieldsAt(prefix, RATIO, { relativeChange: `Change in ${meaning} relative to a positive baseline` }),
      ];
    }),
];

const asinStock = [
  ...fieldsAt('stock', COUNT, {
    available: 'Current regional available units', inbound: 'Current regional inbound units',
    reserved: 'Current regional reserved units', dailyUnits3: 'Three-day average daily units',
    dailyUnits7: 'Seven-day average daily units', dailyUnits14: 'Fourteen-day average daily units',
    weightedDailyUnits: 'Weighted average daily units', units7: 'Seven-day regional units',
    units14: 'Fourteen-day regional units', units30: 'Thirty-day regional units',
  }),
  ...fieldsAt('stock', DAYS, { sellableDays: 'Estimated days of sellable stock' }),
  ...fieldsAt('stock.aging', COUNT, { denominator: 'Current stock denominator for aging',
    bucketTotal: 'Total units in the aging buckets', balanceDifference: 'Difference between stock and aging bucket totals' }),
  ...fieldsAt('stock.aging.buckets[]', COUNT, { quantity: 'Units in the aging bucket' }),
  ...fieldsAt('stock.aging.buckets[]', DAYS, { minDays: 'Minimum stock age', maxDays: 'Maximum stock age' }),
  ...fieldsAt('stock.aging.buckets[]', RATIO, { ratio: 'Fraction of the stock denominator in the bucket' }),
  ...fieldsAt('findings[].window', DAYS, { days: 'Length of the finding evidence window' }),
  ...fieldsAt('findings[].operands[]', QUANTITY, { value: 'Numeric finding operand in the operand’s unit' }),
];

const evidenceCounts = { active: 'Active shipment lines', pending: 'Pending shipment lines',
  closed: 'Closed shipment lines', unknown: 'Shipment lines with unknown status',
  missingActiveQuantities: 'Active lines missing quantities' };
const purchaseQuantities = {
  planQuantity: 'Planned quantity', orderedQuantity: 'Ordered quantity', deliveredQuantity: 'Delivered quantity',
  receivedQuantity: 'Received quantity', unInboundQuantity: 'Quantity not inbounded', balanceQuantity: 'Line balance',
  convertedQuantity: 'Converted plan quantity', unconvertedQuantity: 'Unconverted plan quantity',
  undeliveredQuantity: 'Undelivered quantity', deliveredNotReceivedQuantity: 'Delivered quantity not received',
};
const shipmentQuantities = {
  quantityShipped: 'Shipped quantity', quantityReceived: 'Received shipment quantity',
  inTransit: 'Active unreceived shipment quantity', overReceived: 'Active over-received shipment quantity',
  closedShortage: 'Closed shipment shortage', closedOverReceived: 'Closed shipment over-receipt',
};
const reconciliationQuantities = {
  erpQuantity: 'Current ERP quantity', observedQuantity: 'Observed document quantity',
  difference: 'ERP quantity minus observed quantity', positiveGap: 'Positive ERP-minus-observed gap',
  excess: 'Positive observed-minus-ERP excess', orderedQuantity: purchaseQuantities.orderedQuantity,
  deliveredQuantity: purchaseQuantities.deliveredQuantity, receivedQuantity: 'Observed received quantity',
  undeliveredQuantity: purchaseQuantities.undeliveredQuantity,
  deliveredNotReceivedQuantity: purchaseQuantities.deliveredNotReceivedQuantity,
  pendingShipment: 'Quantity pending shipment', shippedNotArrived: 'Shipped quantity not arrived',
  arrivedNotReceived: 'Arrived quantity not received', unknownStage: 'Quantity with unknown shipment stage',
  overReceived: shipmentQuantities.overReceived, closedShortage: shipmentQuantities.closedShortage,
  closedOverReceived: shipmentQuantities.closedOverReceived,
};
const reconciliationCounts = {
  evidenceRows: 'Observed evidence rows', missingHeaderRows: 'Evidence rows missing a header',
  incompleteRows: 'Incomplete evidence rows', cancelledRows: 'Cancelled evidence rows',
  unknownStatusRows: 'Evidence rows with unknown status',
};
const reconciliationKeys = { stockKeys: 'Stock-backed comparison keys', unmatchedKeys: 'Stock keys with no evidence' };

const shanghai = 'Asia/Shanghai business day';
const snapshot = 'Current snapshot';
const entries = {
  shops: {
    title: 'Published shops', grain: 'One published source account and marketplace per shops row.',
    time: { basis: snapshot, maxSpanDays: null, calendar: shanghai },
    paging: { rowsPerPage: null, projectionLimit: 50 },
    freshness: { source: UNVERIFIED, detail: 'businessDate and lastCompleteDay are calendar dates. The shop publication timestamp is not projected.' },
    fields: fieldsAt('', COUNT, { shopCount: 'Total published shops' }),
    notAdditive: 'Shop count describes the current list.',
    gaps: ['A marketplace without a single current warehouse region may lack resolved regional stock evidence.'],
  },
  overview: {
    title: 'Business overview', grain: 'One period total per currency in totals; one current inventory block per stock dataset, with separate unit rows.',
    time: { basis: shanghai, maxSpanDays: 31, inventoryBasis: snapshot },
    paging: { rowsPerPage: null, projectionLimit: 12, inventoryUnitLimit: 20 },
    freshness: { source: 'Latest projected sales coverage in asOf; current inventory snapshot publication in each inventory block asOf.' },
    fields: [...coverageFields, ...metricFields('totals', overviewMetrics),
      ...inventoryTotals('domestic', domestic), ...inventoryTotals('fba', fba)],
    notAdditive: 'Ratios and current inventory balances. Published sales totals already span source accounts and must stay within one currency.',
    gaps: ['Today can be provisional, dates or conversion rates can be missing, and market coverage is unverified when coverage lacks market identity.',
      'Inventory is unfiltered by the sales dates or marketplace. Missing and mixed inventory units remain separate.'],
  },
  sales: {
    title: 'ASIN sales', grain: 'One period total per account, marketplace, ASIN, SKU, MSKU, owner and currency in rows; totals are period rollups by currency.',
    time: { basis: shanghai, maxSpanDays: 31 },
    paging: { rowsPerPage: 10, totalsProjectionLimit: 12 },
    freshness: { source: 'asOf is the latest published ASIN sales coverage projection for the requested period.' },
    fields: [...coverageFields, ...pageFields, ...metricFields('totals', salesMetrics),
      ...metricFields('rows', salesMetrics, 'identity.sourceAccount')],
    notAdditive: 'Rates and averages. Row sums must stay within one source account and currency. Published currency totals already roll up accounts.',
    gaps: ['Today can be provisional. Unpublished days, unreported metrics, and unavailable currency conversions remain evidence gaps.'],
  },
  diagnostics: {
    title: 'Shop diagnostics', grain: 'One assessed shop overall, one issue group per summary issue row, and one at-risk ASIN per risks row.',
    time: { basis: shanghai, maxSpanDays: 30, inventoryBasis: snapshot },
    paging: { rowsPerPage: null, projectionLimit: 12, issueGroupLimit: 12 },
    freshness: { source: 'publication.salesAsOf, adsAsOf and stockAsOf for published sales, ads and stock respectively.' },
    fields: riskFields,
    notAdditive: 'Issue groups can overlap. Risk ranks and current stock are non-additive. Sums of selected ASIN metrics are unverified.',
    gaps: ['Top risks are capped. ASINs can be unassessable and some spend or regional stock evidence can be incomplete.'],
  },
  asin_diagnostics: {
    title: 'ASIN diagnostics', grain: 'One ASIN in one shop, with fixed performance windows, current regional stock and one finding per findings row.',
    time: { basis: shanghai, maxSpanDays: 30, inventoryBasis: snapshot },
    paging: { rowsPerPage: null, projectionLimit: 12, operandsPerFindingLimit: 10 },
    freshness: { source: 'publication.salesAsOf, adsAsOf and stockAsOf for published sales, ads and regional stock respectively.' },
    fields: [...asinPerformance, ...asinProfit, ...asinStock],
    notAdditive: 'Overlapping windows, comparisons, averages, ratios, current regional stock and finding operands.',
    gaps: ['Incomplete windows, unresolved regional stock or missing profit evidence can leave findings unassessable.'],
  },
  ads: {
    title: 'Campaign overview', grain: 'One campaign-cohort period total per currency in totals.',
    time: { basis: shanghai, maxSpanDays: 31 },
    paging: { rowsPerPage: null, projectionLimit: 12 },
    freshness: { source: 'asOf is the latest applicable campaign reporting coverage projection.' },
    fields: [...coverageFields, ...metricFields('totals', adMetrics),
      { ...fieldsAt('totals[]', COUNT, { campaignCount: 'Campaign identities in this currency group' })[0],
        currencyPath: 'currency' }],
    notAdditive: 'Ratios, averages, daily budget as of period end and campaign counts. Published totals already roll up accounts and must stay within one currency.',
    gaps: ['Some campaigns or days lack reported metrics. Published totals can reflect only known values when an input is missing.'],
  },
  domestic_inventory: {
    title: 'Domestic inventory', grain: 'One published domestic stock row with account, warehouse, product identifiers and unit.',
    time: { basis: snapshot, maxSpanDays: null },
    paging: { rowsPerPage: 25 },
    freshness: { source: 'asOf is the latest domestic inventory snapshot publication.' },
    fields: [...pageFields, ...fieldsAt('rows[].quantities', QUANTITY, domestic)],
    notAdditive: 'Stock balances, reservations and plan, order and purchase quantities.',
    gaps: ['Unknown balances stay missing. Plan, order and purchase quantities can overlap and do not establish arrival schedules.'],
  },
  fba_current: {
    title: 'Current FBA inventory', grain: 'One published current FBA stock row with account, warehouse, product identifiers and unit.',
    time: { basis: snapshot, maxSpanDays: null },
    paging: { rowsPerPage: 25 },
    freshness: { source: 'asOf is the latest current FBA publication.' },
    fields: [...pageFields, ...fieldsAt('rows[].quantities', QUANTITY, fba)],
    notAdditive: 'Stock balances, reservations, ERP transit and fulfilment-centre processing quantities.',
    gaps: ['Balances can overlap. Missing published quantities, units, dates and status stay unknown.'],
  },
  inventory_evidence: {
    title: 'Inventory evidence', grain: 'One observed purchase document or shipment line in the requested account and exact SKU; warehouse grouping also fixes a warehouse.',
    time: { basis: snapshot, maxSpanDays: null },
    paging: { rowsPerPage: 25 },
    freshness: { source: 'observedAt on each evidence line; no complete-source watermark in the projection.' },
    fields: [...pageFields, ...fieldsAt('', COUNT, { unmappedRows: 'Evidence rows without a warehouse mapping' }),
      ...fieldsAt('summary', COUNT, evidenceCounts),
      ...fieldsAt('summary', QUANTITY, { inTransit: shipmentQuantities.inTransit, overReceived: shipmentQuantities.overReceived }),
      ...fieldsAt('rows[].detail', QUANTITY, { ...purchaseQuantities, ...shipmentQuantities })],
    notAdditive: 'Observed quantities, overlapping document stages and published summary balances.',
    gaps: ['Observed lines do not certify open orders. Lines can have unknown status, missing headers, dates or quantities, or no warehouse mapping.',
      'Quantity units are not projected on evidence rows. Domestic SKU grouping does not allocate evidence to warehouses.'],
  },
  inventory_reconciliation: {
    title: 'Inventory reconciliation', grain: 'One comparison per account, SKU and warehouse, or per account and SKU for domestic SKU grouping.',
    time: { basis: snapshot, maxSpanDays: null },
    paging: { rowsPerPage: 25, unitsProjectionLimit: 20 },
    freshness: { source: 'stockAt for the stock publication and evidenceAt for the latest observed evidence in the comparison.' },
    fields: [...pageFields, ...fieldsAt('rows[]', QUANTITY, reconciliationQuantities),
      ...fieldsAt('rows[]', COUNT, reconciliationCounts), ...fieldsAt('summary', QUANTITY, reconciliationQuantities),
      ...fieldsAt('summary', COUNT, { ...reconciliationCounts, ...reconciliationKeys,
        unmappedRows: 'Unmapped evidence rows', documentOnlyKeys: 'Comparison keys without stock rows',
        documentOnlyRows: 'Evidence rows on keys without stock rows' }),
      ...fieldsAt('summary.byUnit[]', QUANTITY, reconciliationQuantities),
      ...fieldsAt('summary.byUnit[]', COUNT, { ...reconciliationKeys, evidenceRows: reconciliationCounts.evidenceRows,
        incompleteRows: reconciliationCounts.incompleteRows })],
    notAdditive: 'ERP and observed balances, document quantities, gaps and excess. Published unit groups and document-only evidence are distinct.',
    gaps: ['Observed evidence does not certify open orders. Missing status, header or stock, unknown stage, unmapped lines and mixed or unknown units affect the comparison.'],
  },
  fba_transit: {
    title: 'FBA shipment transit', grain: 'One observed shipment per rows row and one region and transport mode per summary row.',
    time: { basis: UNVERIFIED, maxSpanDays: 60, detailWindows: [30, 60],
      dateField: 'receivedDate', defaultEndDateCalendar: shanghai },
    paging: { rowsPerPage: 25, summaryProjectionLimit: 6 },
    freshness: { source: 'freshness.processedAt is the latest processed shipment transit publication.' },
    fields: [...pageFields, ...fieldsAt('query', COUNT, { page: 'One-based page number', pageSize: 'Rows per page' }),
      ...fieldsAt('query', DAYS, { windowDays: 'Requested detail window length' }),
      ...fieldsAt('quality', COUNT, { receivedCount: 'Received observations', validCount: 'Valid transit observations',
        excludedCount: 'Received observations excluded from valid transit', missingReceivedCount: 'Observations without a receipt date' }),
      ...['days30', 'days60'].flatMap(window => [
        ...fieldsAt(`summary[].${window}`, COUNT, { count: 'Valid shipments in this window' }),
        ...fieldsAt(`summary[].${window}`, DAYS, { averageDays: 'Mean calendar transit days per shipment' }),
      ]),
      { ...fieldsAt('rows[]', DAYS, { transitDays: 'Calendar days from shipment confirmation to receipt' })[0],
        sumReason: UNVERIFIED }],
    notAdditive: 'The 30- and 60-day windows overlap. Averages are non-additive.',
    gaps: ['Observations with missing dates or invalid transit evidence are excluded from the average. Coverage is observed only.'],
  },
};

const datasets = new Map(tools.map(({ name, description, inputSchema }) => [name, {
  id: name,
  version: 1,
  description: `${description} Field IDs are relative to data; dots descend into objects and [] selects a row in the named collection.`,
  inputSchema,
  ...entries[name],
}]));
const batch = [...catalogBatch2A(entries), ...catalogBatch2B()];
const versions = new Map();
for (const { dataset, projection } of batch) {
  if (!versions.has(dataset.id)) versions.set(dataset.id, new Map());
  versions.get(dataset.id).set(dataset.version, { dataset, projection });
}

function fail(code, message) {
  throw Object.assign(new Error(message), { code });
}

function datasetFor(id, version) {
  const dataset = datasets.get(id);
  const additions = versions.get(id);
  if (!dataset && !additions) fail('UNKNOWN_DATASET', 'Unknown dataset');
  if (dataset && version === dataset.version) return dataset;
  const match = additions?.get(version);
  if (!match) fail('UNKNOWN_VERSION', 'Unknown dataset version');
  return match.dataset;
}

export function listDatasets() {
  return structuredClone([...datasets.values(), ...batch.map(({ dataset }) => dataset)]);
}

export async function readDataset({ id, version, params }, { cookie, localKey, signal, fetchImpl }) {
  const dataset = datasetFor(id, version);
  const addition = versions.get(id)?.get(version);
  if (addition) {
    const data = await readCatalogQuery(id, params, dataset, addition.projection, { cookie, localKey, signal, fetchImpl });
    return { dataset: { id, version }, params, fetchedAt: new Date().toISOString(), data };
  }
  try {
    validateToolArgs(id, params);
  } catch (error) {
    fail('INVALID_PARAMS', error.message);
  }
  const data = await callTool(id, params, { cookie, localKey, signal, fetchImpl });
  return { dataset: { id, version }, params, fetchedAt: new Date().toISOString(), data };
}

function at(value, path) {
  return path.split('.').reduce((object, key) => object?.[key], value);
}

function exactSum(values) {
  let total = 0n;
  let scale = 0;
  for (const value of values) {
    const decimal = typeof value === 'string' || Number.isSafeInteger(value) ? String(value) : '';
    if (!/^-?\d+(?:\.\d+)?$/.test(decimal)) fail('INVALID_DECIMAL', 'Expected an exact decimal');
    const [whole, fraction = ''] = decimal.split('.');
    const places = fraction.length;
    const nextScale = Math.max(scale, places);
    total = total * 10n ** BigInt(nextScale - scale) + BigInt(whole + fraction) * 10n ** BigInt(nextScale - places);
    scale = nextScale;
  }
  if (scale === 0) return total.toString();
  const sign = total < 0n ? '-' : '';
  const digits = (total < 0n ? -total : total).toString().padStart(scale + 1, '0');
  const fraction = digits.slice(-scale).replace(/0+$/, '');
  return sign + digits.slice(0, -scale) + (fraction ? `.${fraction}` : '');
}

export function combine({ result, field, operation, where = {} }) {
  if (!result?.dataset || typeof result.data?.truncated !== 'boolean') {
    fail('INVALID_RESULT', 'Expected one dataset read result');
  }
  const dataset = datasetFor(result.dataset.id, result.dataset.version);
  if (result.data.truncated) fail('TRUNCATED_RESULT', 'Truncated dataset result cannot be summed');
  if (operation !== 'sum') fail('UNKNOWN_OPERATION', 'Unknown combine operation');
  const definition = dataset.fields.find(item => item.id === field);
  if (!definition) fail('UNKNOWN_FIELD', 'Unknown dataset field');
  if (!definition.summable) fail('NON_SUMMABLE_FIELD', 'Dataset field is not summable');
  if (where == null || typeof where !== 'object' || Array.isArray(where) ||
      Reflect.ownKeys(where).some(key => !['currency', 'unit'].includes(key) || typeof where[key] !== 'string')) {
    fail('INVALID_WHERE', 'Expected an exact currency or unit filter');
  }

  const currencyFilter = Object.hasOwn(where, 'currency') ? where.currency : undefined;
  const unitFilter = Object.hasOwn(where, 'unit') ? where.unit : undefined;
  const [collection, valuePath] = field.split('[].');
  const selected = (at(result.data, collection) ?? []).map(row => ({
    currency: definition.currencyPath ? at(row, definition.currencyPath) : null,
    unit: definition.unit === QUANTITY ? at(row, definition.unitPath) : definition.unit,
    source: definition.sourcePath ? at(row, definition.sourcePath) : null,
    value: at(row, valuePath),
  })).filter(row => (currencyFilter === undefined || row.currency === currencyFilter) &&
    (unitFilter === undefined || row.unit === unitFilter));
  if (!selected.length) fail('NO_SELECTED_ROWS', 'No rows match the requested field and filters');

  const hasLabel = value => typeof value === 'string' && value.trim() !== '' && value !== 'unknown';
  if (definition.unit === MONEY && selected.some(row => !hasLabel(row.currency))) fail('MISSING_CURRENCY', 'Selected row lacks currency');
  if (definition.unit === QUANTITY && selected.some(row => !hasLabel(row.unit))) fail('MISSING_UNIT', 'Selected row lacks unit');
  if (dataset.id === 'sales' && dataset.version === 2 && definition.sourcePath &&
      selected.some(row => !hasLabel(row.source))) fail('MISSING_SOURCE', 'Selected row lacks source account');
  if (new Set(selected.map(row => row.currency)).size > 1) fail('MIXED_CURRENCIES', 'Selected rows have different currencies');
  if (new Set(selected.map(row => row.unit)).size > 1) fail('MIXED_UNITS', 'Selected rows have different units');
  if (new Set(selected.map(row => row.source)).size > 1) fail('MIXED_SOURCES', 'Selected rows have different sources');
  const missing = selected.filter(row => row.value == null).length;
  return {
    value: missing ? null : exactSum(selected.map(row => row.value)),
    unit: selected[0].unit,
    currency: definition.unit === MONEY ? selected[0].currency : null,
    missing,
  };
}
