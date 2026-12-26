import { schemas } from './catalog-queries.mjs';

const paths = (prefix, names) => names.split(' ').map(name => prefix + name);
const fields = (prefix, unit, meanings, options = {}) => Object.entries(meanings).map(([name, meaning]) => ({
  id: prefix + name, meaning, unit, summable: false, ...options,
}));
const sharedFields = [
  ...fields('', 'count', {
    page: 'One-based page number',
    pageSize: 'Maximum result rows per page',
    count: 'Matching rows before paging',
    total: 'Matching rows before paging',
  }),
  ...fields('coverage[].', 'count', {
    rowCount: 'Total source rows in the published scope for this Shanghai day, independent of filters and paging. Zero is a successful empty publication; null means absent or unclassified.',
  }),
];
const sharedPaths = [
  ...paths('', 'source grain asOf lastPublishedAt completeness warnings[] unavailableReason'),
  ...paths('queryEcho.', 'mode sourceAccount page pageSize'),
  ...paths('coverage[].', 'snapshotDay status publishedAt'),
  ...paths('rows[].', 'scopeId sourceAccount classification hasUnclassifiedPublications warehouseIds[] marketIds[]'),
  ...paths('rows[].', 'snapshotDay publishedAt sku msku asin fnsku'),
];
const stockPaths = paths('rows[].', 'productId warehouseId warehouseType unit');
const quantityFields = meanings => fields('rows[].', 'by-row unit', meanings, { unitPath: 'unit' });
const domesticQuantities = quantityFields({
  availableQuantity: 'Available stock',
  inboundQuantity: 'Inbound stock',
  reservedQuantity: 'Reserved stock',
  reservedFcTransfer: 'Stock reserved for fulfillment center transfers',
  erpInboundWorking: 'ERP inbound working quantity',
  erpInboundWaitShipped: 'ERP inbound quantity awaiting shipment',
  inventoryQuantity: 'Inventory balance',
  defectiveQuantity: 'Defective stock',
  poQuantity: 'Order quantity',
  purchaseQuantity: 'Purchase quantity',
  plQuantity: 'Plan quantity',
});
const fbaQuantities = quantityFields({
  available: 'Available stock',
  inbound: 'Inbound stock',
  reserved: 'Reserved stock',
  fcTransfer: 'Stock reserved for fulfillment center transfers',
  erpAwaitingOut: 'ERP inbound working quantity',
  erpAwaitingShipment: 'ERP inbound quantity awaiting shipment',
  onHand: 'On-hand inventory balance',
  unsellable: 'Unsellable stock',
  erpInboundShipped: 'ERP inbound quantity shipped',
  erpInboundReceiving: 'ERP inbound quantity being received',
  fcProcessing: 'Stock reserved for fulfillment center processing',
  customerOrders: 'Stock reserved for customer orders',
  goodAvailable: 'Available good stock',
  age030: 'Stock aged 0–30 days',
  age3160: 'Stock aged 31–60 days',
  age6190: 'Stock aged 61–90 days',
  age91180: 'Stock aged 91–180 days',
  ageOver180: 'Stock over 180 days, combined from three source age buckets when all three are present',
});
const voiceFields = [
  ...fields('rows[].', 'count', {
    ncxCount: 'Source negative customer experience count on this snapshot',
    orderCount: 'Source-reported order count on this snapshot. The source does not specify the counting window.',
    mostCommonReturnReasonBucketCount: 'Source count in the most common return-reason bucket on this snapshot',
  }),
  ...fields('rows[].', 'percentage points', {
    ncxRate: 'Source-reported negative customer experience rate, retained in percentage points without rescaling',
  }),
  ...fields('rows[].', 'reported percent', {
    mostCommonReturnReasonBucketPercent: 'Source-reported percentage for the most common return-reason bucket',
  }),
];

const description = 'Use scopes mode with an exact source account to discover scope IDs, then rows mode with one returned ID and both ISO dates, through today in Asia/Shanghai. Measures are decimal strings or null. Page sizes are 25, 50 or 100.';
const time = { basis: 'Asia/Shanghai publication day', dateField: 'snapshotDay', maxSpanDays: 31 };
const paging = { rowsPerPage: 50, allowedPageSizes: [25, 50, 100], maxPage: 100000 };
const freshness = { source: 'asOf is the latest classified retained publication in the requested scope and date range.' };
const coverageGap = 'Coverage is independent of product filters. Published zero is a successful empty scope. An absent day has no retained publication.';
const inventoryGaps = [coverageGap, 'An inventory publication with unresolved warehouse class is unclassified.'];
const stockNotAdditive = 'Balances, stock stages, age buckets and publication counts cannot be summed across snapshot days. Compare stock in the same source unit.';

export function catalogBatch2B() {
  const entries = [
    [{
      id: 'domestic_inventory_daily', title: 'Daily domestic inventory history',
      description: `Read retained domestic inventory. ${description}`,
      grain: 'One retained domestic inventory source row per publication and Shanghai day.',
      fields: domesticQuantities, notAdditive: stockNotAdditive, gaps: inventoryGaps,
    }, [...stockPaths, 'rows[].warehouseCountry']],
    [{
      id: 'fba_inventory_age_daily', title: 'Daily fulfillment inventory and age history',
      description: `Read retained fulfillment inventory and age balances. ${description}`,
      grain: 'One retained fulfillment inventory source row per publication and Shanghai day.',
      fields: fbaQuantities, notAdditive: stockNotAdditive, gaps: inventoryGaps,
    }, [...stockPaths, 'rows[].region']],
    [{
      id: 'buyer_voice_daily', title: 'Daily buyer voice history',
      description: `Read retained buyer voice snapshots. ${description}`,
      grain: 'One retained buyer voice source row, with its product and marketplace identifiers, per publication and Shanghai day.',
      fields: voiceFields,
      notAdditive: 'Buyer voice counts, rates and publication counts are snapshot measures. Source counting windows may overlap between days.',
      gaps: [coverageGap, 'The source does not specify the order count window. lastUpdateDay is a source field; snapshotDay is the publication day.'],
    }, paths('rows[].', 'marketId marketName pcxHealth lastUpdateDay mostCommonReturnReasonBucket')],
  ];
  return entries.map(([definition, projection]) => ({
    dataset: { ...definition, version: 1, inputSchema: schemas[definition.id], time, paging, freshness,
      fields: [...sharedFields, ...definition.fields] },
    projection: [...sharedPaths, ...projection],
  }));
}
