import { Check } from 'typebox/value';

const day = { type: 'string', pattern: '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$', maxLength: 10 };
const id = { type: 'string', pattern: '^[\\p{L}\\p{N}][\\p{L}\\p{N} ._@+-]{0,127}$', maxLength: 128 };
const exact = { type: 'string', pattern: '^(?!\\p{Z}*$)[^\\p{Cc}]+$', maxLength: 200 };
const page = { type: 'integer', minimum: 1, maximum: 100 };
const displayCurrency = { type: 'string', enum: ['original', 'CNY', 'USD', 'GBP', 'EUR'] };
const period = { startDate: day, endDate: day, marketId: id, displayCurrency };
const dates = ['startDate', 'endDate'];
const stock = {
  sourceAccount: id, warehouseId: id, text: id, page,
  stockPresence: { type: 'string', enum: ['all', 'hasStock', 'zeroOrMissing'] },
};

function report({ startDate, endDate, marketId, displayCurrency }) {
  return { startDate, endDate, siteIds: marketId ? [marketId] : [], displayCurrency: displayCurrency ?? 'original' };
}

function inventory({ sourceAccount, warehouseId, text, stockPresence, page }) {
  return { sourceAccount, warehouseIds: warehouseId ? [warehouseId] : [], text, stockPresence, page, pageSize: 25 };
}

const routes = {
  shops: {
    description: 'List published shops and the last complete Shanghai date. Use sourceAccount and marketId together for diagnostics.',
    method: 'GET', path: '/api/business-diagnostics/options', properties: {}, required: [],
    params: () => ({}),
  },
  overview: {
    description: 'Published ASIN sales, profit and order totals by currency across accounts, up to 31 calendar days inclusive. Optional marketId. Inventory totals are separate balances with values and states; never add overlapping balances or mix ERP transit with shipments; 0 differs from missing. Inventory byUnit entries keep units separate; never sum values across units.',
    method: 'POST', path: '/api/overview/query', properties: period, required: dates,
    params: a => ({ ...report(a), includeToday: true }),
  },
  sales: {
    description: 'ASIN sales totals across accounts and 10 rows per page by descending sales, up to 31 days inclusive. term matches ASIN/parent or SKU/MSKU. Use each row’s sourceAccount for diagnostics.',
    method: 'POST', path: '/api/sales/salesAnalysis/query', required: dates,
    properties: { ...period, term: id, termField: { type: 'string', enum: ['asin', 'sku'] }, page },
    params: a => ({ ...report(a), source: 'salesAnalysis', includeToday: true, page: a.page, pageSize: 10,
      termField: a.termField, asinSkuTerms: a.term ? [a.term] : [] }),
  },
  diagnostics: {
    description: 'Single shop issue groups and top ASIN risks through endDate (default last complete Shanghai day). Get both IDs from shops.',
    method: 'GET', path: '/api/business-diagnostics/dashboard', required: ['sourceAccount', 'marketId'],
    properties: { sourceAccount: id, marketId: id, endDate: day, displayCurrency },
    params: ({ sourceAccount, marketId, endDate, displayCurrency }) => ({ sourceAccount, marketId, endDate, displayCurrency }),
  },
  asin_diagnostics: {
    description: 'Diagnose one ASIN in one shop through the last complete Shanghai day or an earlier endDate. Includes profit, advertising, findings and current regional stock. Get sourceAccount and marketId from shops.',
    method: 'GET', path: '/api/business-diagnostics/asin', required: ['sourceAccount', 'marketId', 'asin'],
    properties: { sourceAccount: id, marketId: id, asin: { ...id, maxLength: 64 }, endDate: day, displayCurrency },
    params: ({ sourceAccount, marketId, asin, endDate, displayCurrency }) => ({ sourceAccount, marketId, asin, endDate, displayCurrency }),
  },
  ads: {
    description: 'Campaign overview totals by currency across accounts, up to 31 days inclusive. Filter by marketId, ad type or advertised ASIN text.',
    method: 'POST', path: '/api/ads/overview/query', required: dates,
    properties: { ...period, adType: { type: 'string', enum: ['all', 'SP', 'SB', 'SD'] }, asinText: id },
    params: a => ({ ...report(a), adType: a.adType, asinText: a.asinText }),
  },
  domestic_inventory: {
    description: 'Current domestic stock, 25 rows per page. Search by text or warehouse. Balances and reservations overlap; never add them. Keep plQuantity, poQuantity and purchaseQuantity distinct; never sum or substitute. 0 and missing differ. Never sum values across units.',
    method: 'POST', path: '/api/inventory/domestic/query', properties: stock, required: [], params: inventory,
  },
  fba_current: {
    description: 'Current FBA snapshot by warehouse, 25 rows per page. Search by text. Each balance is separate; reservations may overlap, never add balances. 0 and missing differ; missing dates or status stay unknown. Never sum values across units.',
    method: 'POST', path: '/api/inventory/fba/current/query', properties: stock, required: [], params: inventory,
  },
  inventory_evidence: {
    description: 'Observed lines for an exact inventory account, warehouse and SKU, 25 per page. Optional groupBy=warehouse (default) or sku; sku is domestic only, forbids warehouseId, requires account+sku+kind, and rows may have null warehouseId; never allocate SKU evidence to warehouses. Use domestic stock for plan/order/delivery and FBA warehouses 21/22/37/38 for shipment. Only active lines contribute to inTransit and overReceived. Unmapped rows have no warehouse assignment. Observed is observed only, not verified open orders; missing status, dates or counts stay unknown and 0 is not missing. Compare quantities only within the same unit; never sum across units.',
    method: 'GET', path: '/api/inventory/evidence', required: ['sourceAccount', 'sku', 'kind'],
    properties: { sourceAccount: exact, warehouseId: exact, sku: exact,
      kind: { type: 'string', enum: ['plan', 'order', 'delivery', 'shipment'] }, groupBy: { type: 'string', enum: ['sku', 'warehouse'] }, page },
    params: ({ sourceAccount, warehouseId, sku, kind, groupBy, page }) => ({ sourceAccount, warehouseId, sku, kind, groupBy, page, pageSize: 25 }),
  },
  inventory_reconciliation: {
    description: 'Observed inventory reconciliation by kind (domestic or fba), 25 rows per page. Optional groupBy=warehouse (default) or sku (domestic only, forbids warehouseId). Compares current stock ERP quantity with observed PO undelivered or active shipment unreceived evidence. Observed is observed only, not verified open orders, and difference is not loss. Positive gap and excess are separate and never netted. ERP transit is distinct from shipment transit; overlapping PO/plan/purchase balances and reservations are never added. byUnit separates units; compare quantities only within the same unit and never sum across units (pcs, 套, 台, 个). Missing evidence, unknown stage, missing header or incomplete rows are reported; 0 differs from missing. Summary totals cover stock-backed rows only; document-only quantities are separate with unknown units and are never netted.',
    method: 'GET', path: '/api/inventory/reconciliation', required: ['kind'],
    properties: { kind: { type: 'string', enum: ['domestic', 'fba'] },
      sourceAccount: exact, warehouseId: exact, sku: exact, gapsOnly: { type: 'boolean' }, groupBy: { type: 'string', enum: ['sku', 'warehouse'] }, page },
    params: ({ kind, sourceAccount, warehouseId, sku, gapsOnly, groupBy, page }) => ({ kind, sourceAccount, warehouseId, sku, gapsOnly, groupBy, page, pageSize: 25 }),
  },
  fba_transit: {
    description: 'Observed shipment transit days for UK or other Europe. Overlapping 30/60-day summaries and 25 detail rows by receipt date. Missing dates or modes are excluded and counted, not zero.',
    method: 'GET', path: '/api/fba-transit', required: [],
    properties: { endDate: day, region: { type: 'string', enum: ['all', 'UK', 'EU'] },
      mode: { type: 'string', enum: ['all', 'truck', 'rail', 'sea'] }, windowDays: { type: 'integer', enum: [30, 60] }, page },
    params: ({ endDate, region, mode, windowDays, page }) => ({ endDate, region, mode, windowDays, page, pageSize: 25 }),
  },
};

export const tools = Object.entries(routes).map(([name, { description, properties, required }]) => ({
  name, description, inputSchema: { type: 'object', properties, required, additionalProperties: false },
}));

export { validate as validateToolArgs };

function validate(name, args) {
  const descriptor = tools.find(t => t.name === name);
  if (!descriptor || !Check(descriptor.inputSchema, args)) throw new Error('Invalid tool or arguments');
  if (name === 'inventory_evidence') {
    if ([args.sourceAccount, args.warehouseId, args.sku].some(value => value !== undefined && value.length > 200)) {
      throw new Error('Invalid inventory identity');
    }
    if (args.groupBy === 'sku') {
      if (args.kind === 'shipment' || args.warehouseId !== undefined) throw new Error('Invalid inventory grouping');
    } else {
      if (args.warehouseId === undefined) throw new Error('Invalid tool or arguments');
      if (args.kind === 'shipment' && !['21', '22', '37', '38'].includes(args.warehouseId)) {
        throw new Error('Invalid shipment warehouse');
      }
    }
  }
  if (name === 'inventory_reconciliation') {
    if ([args.sourceAccount, args.warehouseId, args.sku].some(value => value !== undefined && value.length > 200)) {
      throw new Error('Invalid inventory identity');
    }
    if (args.groupBy === 'sku') {
      if (args.kind !== 'domestic' || args.warehouseId !== undefined) throw new Error('Invalid inventory grouping');
    }
  }
  const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
  for (const date of [args.startDate, args.endDate]) {
    if (date && (!Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date ||
        date > today || (['diagnostics', 'asin_diagnostics'].includes(name) && date === today))) throw new Error('Invalid business date');
  }
  if (args.startDate && (args.endDate < args.startDate || Date.parse(args.endDate) - Date.parse(args.startDate) > 30 * 86400000)) {
    throw new Error('Invalid report period');
  }
}

const metricNames = [
  'units', 'orders', 'sales', 'actualSales', 'netProfit', 'netMargin', 'organicOrders', 'adOrders',
  'impressions', 'clicks', 'ctr', 'cvr', 'adSpend', 'cpc', 'acos', 'acoas', 'refunds', 'refundRate',
  'refundAmount', 'returns', 'returnRate', 'dailyBudget', 'cost', 'adSales', 'cpa', 'roiOrRoas',
];
const domestic = ['availableQuantity', 'inventoryQuantity', 'reservedQuantity', 'reservedFCTransfer',
  'erpInboundWorking', 'erpInboundWaitShipped', 'inboundQuantity', 'defectiveQuantity', 'plQuantity', 'poQuantity', 'purchaseQuantity'];
const fba = ['available', 'inbound', 'reserved', 'fcTransfer', 'erpAwaitingOut', 'erpAwaitingShipment', 'onHand', 'unsellable',
  'erpInboundShipped', 'erpInboundReceiving', 'fcProcessing', 'customerOrders', 'goodAvailable'];
const shipmentLine = ['shipmentId', 'warehouseId', 'id', 'sku', 'status', 'bucket', 'quantityShipped', 'quantityReceived',
  'inTransit', 'overReceived', 'closedShortage', 'closedOverReceived', 'deliveryCode', 'confirmShipmentDate',
  'expectArrivalDate', 'actualArrivalDate', 'receivingAt', 'stage'];
const purchaseLine = ['documentId', 'missingHeader', 'status', 'statusName', 'lineStatus', 'lineStatusName', 'supplierCode', 'supplierName',
  'createdAt', 'planCode', 'poCode', 'poItemId', 'batchCode', 'deliveryCode', 'planQuantity', 'orderedQuantity',
  'deliveredQuantity', 'receivedQuantity', 'unInboundQuantity', 'balanceQuantity',
  'convertedQuantity', 'unconvertedQuantity', 'undeliveredQuantity', 'deliveredNotReceivedQuantity',
  'expectDeliveryDate', 'planExpectDeliveryDate', 'delayExpectDeliveryDate',
  'deliveryDate', 'shipmentDate', 'receiptDate', 'unstableLineId'];

const reconciliationQuantities = ['erpQuantity', 'observedQuantity', 'difference', 'positiveGap', 'excess',
  'orderedQuantity', 'deliveredQuantity', 'receivedQuantity', 'undeliveredQuantity', 'deliveredNotReceivedQuantity',
  'pendingShipment', 'shippedNotArrived', 'arrivedNotReceived', 'unknownStage', 'overReceived',
  'closedShortage', 'closedOverReceived'];
const reconciliationCounts = ['evidenceRows', 'missingHeaderRows', 'incompleteRows', 'cancelledRows', 'unknownStatusRows'];
function positiveQuantity(value) {
  return typeof value === 'string' && /^[0-9]+(\.[0-9]+)?$/.test(value) && /[1-9]/.test(value);
}
// Only published business fields enter the model context. Keep decimal strings and nulls intact.
function evidence(name, data, cookie, localKey, args) {
  const result = { truncated: false, missingEvidence: false };
  function scalar(value) {
    if (typeof value === 'string') {
      if (value.includes(localKey) || value.includes(cookie.slice('yfn_admin_session='.length)) ||
          /yfn_admin_session|x-yfn-local-key|https?:\/\/|[\x00-\x1f]/i.test(value)) {
        result.truncated = true;
        return null;
      }
      if (value.length > 200) {
        result.truncated = true;
        return value.slice(0, 200);
      }
      return value;
    }
    return Number.isFinite(value) || typeof value === 'boolean' ? value : null;
  }
  function fields(obj, keys) {
    return Object.fromEntries(keys.filter(k => Object.hasOwn(obj ?? {}, k)).map(k => [k, scalar(obj[k])]));
  }
  function list(values, max, project) {
    if (!Array.isArray(values)) return [];
    if (values.length > max) result.truncated = true;
    return values.slice(0, max).map(project);
  }
  function metrics(row) {
    const values = {};
    for (const key of metricNames) {
      if (!Object.hasOwn(row.metrics ?? {}, key)) continue;
      const metric = row.metrics[key];
      values[key] = { value: scalar(metric?.value), state: scalar(metric?.state) };
      if (values[key].value === null) result.missingEvidence = true;
    }
    if (!Object.keys(values).length) result.missingEvidence = true;
    return { ...fields(row, ['currency', 'campaignCount']), metrics: values };
  }

  Object.assign(result, fields(data, ['asOf', 'completeness', 'unavailableReason']));
  result.warnings = list(data.warnings, 5, scalar);
  if (data.completeness && data.completeness !== 'complete') result.missingEvidence = true;
  const coverage = name === 'ads' ? data.item?.coverage : data.coverage;
  if (name === 'inventory_evidence') {
    result.coverage = scalar(coverage);
  } else if (coverage) {
    result.coverage = { ...fields(coverage, ['state', 'coveredDays', 'presentDays', 'expectedDays']),
      missingDates: list(coverage.missingDates, 31, scalar), reasonCodes: list(coverage.reasonCodes, 10, scalar) };
    if (result.coverage.missingDates.length) result.missingEvidence = true;
  }
  if (data.conversion) {
    result.conversion = fields(data.conversion, ['requested', 'applied', 'rateAsOf', 'unavailableReason']);
    if (result.conversion.unavailableReason) result.missingEvidence = true;
  }

  let rows;
  if (name === 'shops') {
    Object.assign(result, fields(data, ['businessDate', 'lastCompleteDay', 'shopCount']));
    rows = result.shops = list(data.shops, 50, shop => fields(shop,
      ['sourceAccount', 'marketId', 'label', 'shopName', 'siteCode', 'region', 'currency']));
    if (data.shopCount > rows.length) result.truncated = true;
  } else if (name === 'diagnostics') {
    result.endDate = scalar(data.endDate);
    result.publication = fields(data.publication, ['salesAsOf', 'adsAsOf', 'stockAsOf']);
    result.summary = {
      ...fields(data.summary, ['assessedAsins', 'unassessableAsins', 'spendCaveat']),
      reasonCodes: list(data.summary?.reasonCodes, 10, scalar),
      issueGroups: list(data.summary?.issueGroups, 12, issue => fields(issue,
        ['code', 'severity', 'title', 'asinCount', 'evidenceState', 'caveat'])),
    };
    result.risks = list(data.risks?.top, 12, risk => ({
      ...fields(risk, ['asin', 'severity', 'score', 'assessed', 'evidenceState', 'netProfit7', 'netMargin7',
        'units7', 'sales7', 'available', 'sellableDays', 'sellableDaysState', 'clicks7', 'adSpend7']),
      findingCodes: list(risk.findingCodes, 10, scalar), reasonCodes: list(risk.reasonCodes, 10, scalar),
    }));
    if (!result.summary.assessedAsins || result.summary.unassessableAsins) result.missingEvidence = true;
    if (data.risks?.truncated || data.risks?.totalAssessed > result.risks.length) result.truncated = true;
  } else if (name === 'asin_diagnostics') {
    result.endDate = scalar(data.endDate);
    result.publication = fields(data.publication, ['salesAsOf', 'adsAsOf', 'stockAsOf']);
    result.identity = fields(data.identity, ['sourceAccount', 'marketId', 'asin', 'title', 'region', 'regionState']);
    const windowKeys = ['start', 'end', 'days'];
    result.performance = {};
    for (const key of ['d7', 'd14', 'd30']) {
      const period = data.performance?.[key];
      const metrics = period?.metrics;
      result.performance[key] = {
        window: fields(period?.window, windowKeys),
        metrics: {
          ...fields(metrics, ['units', 'orders', 'sales', 'actualSales', 'netProfit', 'adSpend', 'adSales', 'clicks',
            'impressions', 'adOrders', 'refunds', 'refundAmount', 'returns', 'provenance']),
          ratios: fields(metrics?.ratios, ['netMargin', 'acos', 'adCostOfSales', 'ctr', 'cvr', 'cpc', 'cpa',
            'realizedSalesPerUnit', 'netProfitPerUnit', 'adSpendPerUnit', 'refundRate', 'returnRate']),
          coverage: { ...fields(metrics?.coverage, ['state', 'expectedDays', 'presentDays']),
            missingDates: list(metrics?.coverage?.missingDates, 30, scalar), reasonCodes: list(metrics?.coverage?.reasonCodes, 10, scalar) },
        },
      };
      if (metrics?.coverage?.state !== 'complete' || metrics?.netProfit == null) result.missingEvidence = true;
    }
    const profit = data.profitDiagnosis;
    result.profitDiagnosis = profit == null ? null : {
      ...fields(profit, ['classification', 'evidenceState', 'netProfit', 'adSpend', 'profitBeforeAds',
        'adSpendShare', 'netProfitPerUnit', 'profitBeforeAdsPerUnit']),
      window: fields(profit.window, windowKeys), baselineWindow: fields(profit.baselineWindow, windowKeys),
      reasonCodes: list(profit.reasonCodes, 10, scalar),
      changes: Object.fromEntries(['netProfit', 'profitBeforeAds', 'adSpend', 'realizedSalesPerUnit', 'refundAmount']
        .filter(key => Object.hasOwn(profit.changes ?? {}, key)).map(key => [key, fields(profit.changes[key],
          ['current', 'previous', 'delta', 'relativeChange', 'baselineState', 'deltaState'])])),
    };
    const stock = data.stock;
    result.stock = {
      ...fields(stock, ['region', 'regionState', 'available', 'availableState', 'inbound', 'reserved', 'asOf', 'asOfKind',
        'dailyUnits3', 'dailyUnits7', 'dailyUnits14', 'weightedDailyUnits', 'sellableDays', 'sellableDaysState',
        'units7', 'units14', 'units30', 'lowStock', 'slowStock', 'noSalesWithStock', 'denominatorState']),
      denominatorMarkets: list(stock?.denominatorMarkets, 20, scalar), reasonCodes: list(stock?.reasonCodes, 10, scalar),
      aging: { ...fields(stock?.aging, ['state', 'denominator', 'bucketTotal', 'balanceDifference']),
        buckets: list(stock?.aging?.buckets, 5, bucket => fields(bucket, ['key', 'minDays', 'maxDays', 'quantity', 'ratio'])),
        reasonCodes: list(stock?.aging?.reasonCodes, 10, scalar) },
    };
    result.findings = list(data.findings, 12, finding => ({
      ...fields(finding, ['code', 'group', 'severity', 'evidenceState', 'title', 'detail', 'threshold', 'caveat']),
      window: fields(finding.window, windowKeys),
      operands: list(finding.operands, 10, op => fields(op, ['name', 'label', 'value', 'unit'])),
      action: fields(finding.action, ['code', 'label']), reasonCodes: list(finding.reasonCodes, 10, scalar),
    }));
    if (!result.identity.asin || result.stock.available == null || !profit || profit.evidenceState === 'insufficient' ||
        result.findings.some(f => f.evidenceState === 'insufficient')) result.missingEvidence = true;
  } else if (name === 'overview' || name === 'ads') {
    const source = name === 'overview' ? data.item?.sales : data.item;
    rows = result.totals = list(source?.totals, 12, metrics);
    if (source?.state) result.state = scalar(source.state);
    if (name === 'overview') {
      const inventory = data.item?.inventory;
      result.inventory = { ...fields(inventory, ['dateScopeApplied', 'marketplaceScopeApplied', 'scopeReasonCode']) };
      for (const [kind, balances] of [['domestic', domestic], ['fba', fba]]) {
        const block = inventory?.[kind];
        if (block == null) {
          result.inventory[kind] = null;
          result.missingEvidence = true;
          continue;
        }
        const projected = fields(block, ['source', 'dataset', 'snapshot', 'state', 'asOf', 'rows', 'unitState',
          'unitReasonCode', 'unitVariants']);
        projected.totals = block.totals == null ? null : Object.fromEntries(balances
          .filter(key => Object.hasOwn(block.totals, key))
          .map(key => [key, fields(block.totals[key], ['value', 'state'])]));
        projected.byUnit = list(block.byUnit, 20, entry => {
          const totals = entry.totals == null ? null : Object.fromEntries(balances
            .filter(key => Object.hasOwn(entry.totals, key))
            .map(key => [key, fields(entry.totals[key], ['value', 'state'])]));
          return { ...fields(entry, ['unit', 'unitState', 'rows']), totals };
        });
        if (projected.totals == null || balances.some(key => projected.totals[key]?.value == null) ||
            block.state !== 'available' || block.unitState !== 'single') result.missingEvidence = true;
        result.inventory[kind] = projected;
      }
    }
  } else if (name === 'sales') {
    result.totals = list(data.totals, 12, metrics);
    rows = result.rows = list(data.rows, 10, row => ({
      identity: fields(row.identity, ['sourceAccount', 'marketId', 'asin', 'sku', 'owner', 'currency']), ...metrics(row),
    }));
  } else if (name === 'inventory_evidence') {
    result.groupBy = scalar(data.groupBy ?? args?.groupBy ?? 'warehouse');
    result.unmappedRows = scalar(data.unmappedRows);
    result.summary = data.summary == null ? null : fields(data.summary,
      ['active', 'pending', 'closed', 'unknown', 'inTransit', 'overReceived', 'missingActiveQuantities']);
    if (result.unmappedRows || result.summary?.missingActiveQuantities || result.summary?.unknown ||
        (result.summary?.active && (result.summary.inTransit == null || result.summary.overReceived == null))) {
      result.missingEvidence = true;
    }
    rows = result.rows = list(data.rows, 25, row => {
      const detail = fields(row.detail, row.kind === 'shipment' ? shipmentLine : purchaseLine);
      detail.gaps = list(row.detail?.gaps, 10, scalar);
      if (detail.missingHeader === true || detail.gaps.length ||
          (detail.bucket === 'active' && (detail.inTransit == null || detail.overReceived == null))) {
        result.missingEvidence = true;
      }
      return { ...fields(row, ['kind', 'documentCode', 'lineId', 'observedAt', 'warehouseId']), detail };
    });
  } else if (name === 'inventory_reconciliation') {
    result.kind = scalar(data.kind);
    result.coverage = scalar(data.coverage);
    if (result.coverage !== 'observedOnly') result.missingEvidence = true;
    result.groupBy = scalar(data.groupBy ?? args?.groupBy ?? 'warehouse');
    const source = data.summary;
    result.summary = source == null ? null : {
      ...fields(source, [...reconciliationQuantities, ...reconciliationCounts, 'stockKeys', 'unmatchedKeys',
        'unmappedRows', 'documentOnlyKeys', 'documentOnlyRows', 'unitState', 'unit', 'stockAt', 'evidenceAt']),
      gaps: list(source.gaps, 20, scalar),
      byUnit: list(source.byUnit, 20, entry => fields(entry, [...reconciliationQuantities,
        'unit', 'unitState', 'stockKeys', 'evidenceRows', 'unmatchedKeys', 'incompleteRows'])),
    };
    const summary = result.summary;
    if (summary == null || summary.observedQuantity == null || summary.erpQuantity == null || !summary.evidenceRows ||
        summary.incompleteRows > 0 || summary.missingHeaderRows > 0 || summary.unmatchedKeys > 0 ||
        summary.unmappedRows > 0 || summary.unknownStatusRows > 0 || summary.documentOnlyKeys > 0 ||
        summary.documentOnlyRows > 0 || positiveQuantity(summary.positiveGap) || positiveQuantity(summary.excess) ||
        summary.unitState !== 'single' || summary.gaps.length > 0) {
      result.missingEvidence = true;
    }
    rows = result.rows = list(data.rows, 25, row => ({
      ...fields(row, ['sourceAccount', 'warehouseId', 'sku', 'unit', 'stockMissing', 'stockAt', 'evidenceAt',
        ...reconciliationQuantities, ...reconciliationCounts]),
      gaps: list(row.gaps, 20, scalar),
    }));
    if (result.rows.some(row => row.observedQuantity == null || row.erpQuantity == null || row.stockMissing === true ||
        row.incompleteRows > 0 || row.missingHeaderRows > 0 || row.unknownStatusRows > 0 ||
        positiveQuantity(row.positiveGap) || positiveQuantity(row.excess) || row.gaps.length > 0)) {
      result.missingEvidence = true;
    }
  } else if (name === 'fba_transit') {
    result.query = fields(data.queryEcho, ['endDate', 'region', 'mode', 'windowDays', 'page', 'pageSize']);
    result.quality = fields(data.quality, ['receivedCount', 'validCount', 'excludedCount', 'missingReceivedCount']);
    result.freshness = fields(data.freshness, ['processedAt', 'coverage']);
    result.summary = list(data.summary, 6, s => ({
      ...fields(s, ['region', 'mode']), days30: fields(s.days30, ['count', 'averageDays']),
      days60: fields(s.days60, ['count', 'averageDays']),
    }));
    rows = result.rows = list(data.rows, 25, row => fields(row,
      ['sourceAccount', 'shipmentId', 'country', 'region', 'mode', 'shippedDate', 'receivedDate', 'transitDays', 'exclusionReason']));
    if (!result.quality.validCount || result.quality.excludedCount || result.warnings.includes('noProcessedData')) {
      result.missingEvidence = true;
    }
  } else {
    const balances = name === 'domestic_inventory' ? domestic : fba;
    rows = result.rows = list(data.rows, 25, row => {
      const quantities = fields(row.quantities, balances);
      if (balances.some(k => quantities[k] == null)) result.missingEvidence = true;
      return { identity: fields(row.identity, ['sourceAccount', 'warehouseId', 'warehouseName', 'region',
        'warehouseCountry', 'sku', 'msku', 'asin', 'fnsku', 'unit']), quantities };
    });
  }
  if (rows?.length === 0) result.missingEvidence = true;
  if (result.rows) {
    Object.assign(result, fields(data, ['page', 'pageSize', 'total', 'count']));
    if (result.total > result.rows.length || (result.page ?? result.query?.page) > 1) result.truncated = true;
  }
  if (Buffer.byteLength(JSON.stringify(result)) > 32768) return { truncated: true, missingEvidence: true };
  return result;
}

export async function callTool(name, args, { cookie, localKey, signal, fetchImpl = fetch }) {
  if (typeof cookie !== 'string' || !/^yfn_admin_session=[a-fA-F0-9]{64}$/.test(cookie) ||
      typeof localKey !== 'string' || !/^[\x21-\x7e]{1,512}$/.test(localKey)) {
    throw new Error('Invalid credentials');
  }
  validate(name, args);
  const { method, path, params } = routes[name];
  const body = params(args);
  const url = new URL(path, 'http://127.0.0.1:5080');
  const headers = { Cookie: cookie, 'X-Yfn-Local-Key': localKey };
  const options = { method, headers, signal, redirect: 'error' };
  if (method === 'POST') {
    headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  } else {
    for (const [k, v] of Object.entries(body)) if (v !== undefined) url.searchParams.set(k, v);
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
    return evidence(name, data, cookie, localKey, args);
  } catch {
    if (signal?.aborted) throw new DOMException('Request cancelled', 'AbortError');
    if (response?.status === 401 || response?.status === 403) throw new Error('Authentication required');
    throw new Error('Business data unavailable');
  }
}
