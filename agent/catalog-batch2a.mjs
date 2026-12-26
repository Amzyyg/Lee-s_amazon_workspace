import { dailyLedgerQuantities, domesticSkuQuantities, metricNames, movementQuantities, schemas } from './catalog-queries.mjs';

const words = text => text.split(' ');
const paths = (prefix, names) => words(names).map(name => `${prefix}${name}`);
const fields = (prefix, unit, meanings, options = {}) => Object.entries(meanings).map(([name, meaning]) => ({
  id: prefix + name, meaning, unit, summable: false, ...options,
}));
const unverified = { sumReason: 'unverified' };
const additiveAds = {
  impressions: 'Ad impressions', clicks: 'Ad clicks', adOrders: 'Ad-attributed orders',
  cost: 'Advertising cost', adSales: 'Ad-attributed sales',
};
const adAmounts = {
  ...additiveAds, dailyBudget: 'Daily budget snapshot', cpc: 'Average cost per click',
  cpa: 'Average cost per order', ctr: 'Click-through rate', cvr: 'Order conversion rate',
  acos: 'Cost divided by ad sales', roiOrRoas: 'Ad sales divided by cost',
  costShare: 'Share of scope spend', clicksShare: 'Share of scope clicks', ordersShare: 'Share of scope orders',
};
const adUnit = name => ['impressions', 'clicks', 'adOrders'].includes(name) ? 'count' :
  ['dailyBudget', 'cost', 'adSales', 'cpc', 'cpa'].includes(name) ? 'money' : 'ratio';
function adMetrics(prefix, names, summable = false, uncertain = false) {
  return names.map(name => ({
    id: `${prefix}${name}.value`, meaning: adAmounts[name], unit: adUnit(name),
    summable: summable && Object.hasOwn(additiveAds, name),
    ...(summable && { currencyPath: 'currency' }), ...(uncertain && unverified),
  }));
}
const shared = [
  ...paths('', 'asOf lastPublishedAt completeness unavailableReason source grain currency warnings[]'),
  ...paths('coverage.', 'state expected.start expected.end missingDates[] sources[].source sources[].latestDate'),
  ...paths('conversion.', 'requested applied rateAsOf rateSource unavailableReason rates[].currency rates[].month rates[].field'),
];
const conversionFields = fields('conversion.rates[].', 'ratio', { rate: 'Reported conversion rate from the published rate book' });
const reportFields = [
  ...conversionFields,
  ...fields('', 'count', { page: 'One-based page number', pageSize: 'Rows per page', total: 'Matching rows', count: 'Matching rows' }),
  ...fields('coverage.', 'days', { coveredDays: 'Covered report days', expectedDays: 'Requested report days' }),
];
const reportTime = { basis: 'Asia/Shanghai business day', maxSpanDays: 366 };
const reportPaging = { rowsPerPage: 25, maxRowsPerPage: 200, maxPage: 100000 };
const reportFreshness = { source: 'asOf reports the latest applicable publication.' };
const states = (prefix, names) => names.map(name => `${prefix}${name}.state`);
const status = prefix => paths(prefix, 'stateCode deliveryStatus observedAt source overriddenByParent parentStateCode parentObservedAt');
const identity = prefix => [
  ...paths(prefix, 'marketId campaignId name portfolioId portfolioName adType targetingMode targetingCategory currency shopId siteId metadataDate shopName siteName'),
  ...status(prefix + 'status.'),
];
const identityFields = prefix => fields(prefix + 'categoryEvidence.', 'count', {
  exact: 'Exact-match keyword evidence', phrase: 'Phrase-match keyword evidence',
  broad: 'Broad-match keyword evidence', unknown: 'Unknown-match keyword evidence', target: 'Product-target evidence',
});
const changeNames = ['current', 'previous', 'absoluteChange', 'relativeChange'];
const changeFields = (prefix, metrics) => metrics.flatMap(({ id, meaning, unit }) => {
  const name = id.split('.').at(-2);
  return changeNames.map(change => ({
    id: `${prefix}${name}.${change}`, meaning: `${meaning}, ${change}`,
    unit: change === 'relativeChange' ? 'ratio' : unit, summable: false,
  }));
});
const changePaths = (prefix, names) => names.map(name => `${prefix}${name}.baselineState`);
const comparison = paths('comparison.', 'enabled currentPeriod.start currentPeriod.end previousPeriod.start previousPeriod.end unavailableReason');
const totalsFields = (prefix, summable = false) => [
  ...fields(prefix, 'count', { campaignCount: 'Identities contributing to the currency total' }),
  ...adMetrics(prefix + 'metrics.', metricNames.ads, summable),
];
const totalsPaths = prefix => [prefix + 'currency', ...states(prefix + 'metrics.', metricNames.ads)];

const orderCounts = { orders: 'Orders', units: 'Units ordered' };
const orderFields = ['current.', 'comparison.'].flatMap(prefix => [
  ...fields(prefix + 'cells[][].', 'count', orderCounts, unverified),
  ...fields(prefix + 'byHour[].', 'count', orderCounts, { summable: true }),
  ...fields(prefix + 'byWeekday[].', 'count', orderCounts, { summable: true }),
  ...fields(prefix + 'total.', 'count', orderCounts),
  ...fields(prefix + 'missingHour.', 'count', orderCounts),
  ...fields(prefix + 'period.', 'days', { calendarDays: 'Included calendar days', 'weekdayCounts[]': 'Included days per weekday' }),
  ...fields(prefix + 'period.', 'count', { weeks: 'Requested number of weeks' }),
  ...fields('sites[].' + prefix + 'cells[][].', 'count', orderCounts, unverified),
  ...fields('sites[].' + prefix + 'total.', 'count', orderCounts, { summable: true }),
  ...fields('sites[].' + prefix + 'missingHour.', 'count', orderCounts, { summable: true }),
]);
const orderPaths = [
  ...paths('', 'asOf timeZones[] sites[].code sites[].label sites[].timeZones[] coverage.state coverage.verifiedThrough coverage.gapDates[] coverage.categoryState'),
  ...['current.', 'comparison.'].flatMap(prefix => paths(prefix + 'period.', 'mode requestedStart requestedEnd start end excludedDates[]')),
];

const adsRowNames = [...metricNames.ads, ...metricNames.shares];
const adsRowFields = adMetrics('rows[].metrics.', adsRowNames, false, true);
const adTotalFields = totalsFields('totals[].', true);
const usageFields = ['current.', 'previous.'].flatMap(period => [
  ...fields('rows[].usage.' + period, 'days', { pairedDays: 'Days with both cost and budget', expectedDays: 'Requested days' }),
  ...fields('rows[].usage.' + period, 'ratio', { ratio: 'Total cost divided by total budget' }),
  ...fields('rows[].usage.' + period, 'money', { 'sumCost.value': 'Cost on paired days', 'sumBudget.value': 'Budget on paired days' }),
]);
const usagePaths = ['current.', 'previous.'].flatMap(period => paths('rows[].usage.' + period, 'state sumCost.state sumBudget.state'));

const windowNames = ['selected', 'd7', 'd14', 'd30'];
const windowMetrics = ['clicks', 'cost', 'adSales', 'adOrders', 'cvr'];
const windowPrefixes = windowNames.flatMap(name => [
  `periodComparison.rows.*.${name}.`, `periodComparison.totals.${name}.`,
]);
const spellingPrefixes = ['rows[].spellings[].additive.', 'rows[].spellings[].groups[].additive.'];
const detailFields = [
  ...reportFields, ...identityFields('item.identity.'), ...totalsFields('item.overview.totals[].'),
  ...fields('item.overview.coverage.', 'days', { coveredDays: 'Covered report days', expectedDays: 'Requested report days' }),
  ...adMetrics('item.overview.trend[].points[].metrics.', metricNames.ads, false, true),
  ...adMetrics('rows[].metrics.', metricNames.ads, false, true), ...totalsFields('totals[].', true),
  ...fields('rows[].', 'count', { recordCount: 'Records represented in the aggregate search term' }, unverified),
  ...fields('rows[].', 'money', { bid: 'Published bid snapshot' }, unverified),
  ...spellingPrefixes.flatMap(prefix => adMetrics(prefix, Object.keys(additiveAds), false, true)),
  ...fields('periodComparison.', 'count', { populationCount: 'Search-term identities in the selected population' }, unverified),
  ...fields('periodComparison.withRecordCount.', 'count',
    Object.fromEntries(windowNames.map(name => [name, `Search-term identities with a record in ${name}`])), unverified),
  ...windowPrefixes.flatMap(prefix => adMetrics(prefix + 'metrics.', windowMetrics, false, true)),
];
const detailPaths = [
  ...shared, ...identity('item.identity.'), ...totalsPaths('item.overview.totals[].'), ...totalsPaths('totals[].'),
  ...paths('aggregationScope.', 'marketId campaignId allMatchingSourceAccounts'),
  ...paths('item.overview.', 'coverage.expected.start coverage.expected.end coverage.missingDates[] trend[].currency trend[].points[].date'),
  ...states('item.overview.trend[].points[].metrics.', metricNames.ads),
  ...paths('rows[].', 'rowId rowKind stKey aggregateKey displayQuery sources[] adGroupId adGroupName name productAdId asin sku keywordId keywordText matchType matchKind matchLabel origin targetId targetExpression targetType placementName placement bidAdjustment.text bidAdjustment.raw itemKey searchTerm sourceFamily targetFamily text targetText metadataDate delivery.state delivery.reason'),
  ...paths('rows[].', 'spellings[].query spellings[].groups[].adGroupId spellings[].groups[].adGroupName groups[].adGroupId groups[].adGroupName targets[].sourceFamily targets[].adGroupId targets[].adGroupName targets[].targetId targets[].text targets[].matchType targets[].matchLabel targets[].matchKind'),
  ...['state.', 'productState.', 'adGroupState.'].flatMap(prefix => status('rows[].' + prefix)),
  ...states('rows[].metrics.', metricNames.ads),
  ...spellingPrefixes.flatMap(prefix => states(prefix, Object.keys(additiveAds))),
  ...paths('', 'scope.adGroupId scope.adGroupName scope.targetFamily scope.targetId scope.targetLabel scope.matched sourcesLatest[].source sourcesLatest[].latestDate periodComparison.timezone periodComparison.anchorDate periodComparison.periods[].key periodComparison.periods[].start periodComparison.periods[].end periodComparison.periods[].coverage'),
  ...windowPrefixes.flatMap(prefix => [prefix + 'state', ...states(prefix + 'metrics.', windowMetrics)]),
];

const stockPaging = { rowsPerPage: 50, allowedPageSizes: [25, 50, 100, 200], maxPage: 100000 };
const reviewPaging = { rowsPerPage: 50, allowedPageSizes: [25, 50, 100], maxPage: 100000 };
const snapshotTime = { basis: 'Current published snapshot', maxSpanDays: null };
const pagingFields = [
  ...reportFields.filter(field => ['page', 'pageSize', 'total', 'count'].includes(field.id)),
  ...fields('queryEcho.', 'count', { page: 'Applied page number', pageSize: 'Applied page size' }),
];
const publishedPaths = paths('', 'source grain asOf lastPublishedAt completeness unavailableReason warnings[] columns[] dataVersion batchIds[]');
const inventoryEcho = paths('queryEcho.', 'sourceAccount warehouseIds[] categoryIds[] ownerIds[] text stockPresence sort.field sort.direction exactIdentity.sourceAccount exactIdentity.warehouseId exactIdentity.sku exactIdentity.msku exactIdentity.asin exactIdentity.fnsku');
const ledgerPaths = [
  ...publishedPaths, ...inventoryEcho,
  ...paths('queryEcho.', 'countryIds[] regionIds[] dispositionIds[] startDate endDate preset eventTypes[] referenceIds[] reconciliation exactIdentity.country exactIdentity.disposition'),
  ...paths('coverage.', 'expected.start expected.end missingDates[] sources[].source sources[].missingDates[] sources[].asOf sources[].note'),
  ...paths('rows[].', 'rowKey batchId reportDate sourceCreatedAt sourceUpdatedAt'),
  ...paths('rows[].identity.', 'sourceAccount warehouseId warehouseName country sku msku asin fnsku productName sourceMsku disposition'),
];
const ledgerFields = [
  ...pagingFields,
  ...['coverage.', 'coverage.sources[].'].flatMap(prefix => fields(prefix, 'days', {
    coveredDays: 'Days with published scope coverage', expectedDays: 'Requested days',
  })),
];
const quantityLabels = names => Object.fromEntries(names.map(name => [
  name, name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase(),
]));
const agingMetrics = [
  ['summary.inventoryValue.', 'money', 'Inventory value'],
  ['summary.sellingValue.', 'money', 'Sellable stock value'],
  ['summary.transitValue.', 'money', 'Transit stock value'],
  ['summary.sellingQuantity.', 'by-row unit', 'Sellable stock quantity'],
  ['summary.over90Quantity.', 'by-row unit', 'Stock older than 90 days'],
  ['summary.over180Quantity.', 'by-row unit', 'Stock older than 180 days'],
  ['buckets[].quantity.', 'by-row unit', 'Stock quantity in age bucket'],
  ['buckets[].value.', 'money', 'Stock value in age bucket'],
  ['categories[].quantity.', 'by-row unit', 'Stock older than 90 days in category'],
].flatMap(([prefix, unit, label]) => [
  ...fields(prefix, unit, { value: label, knownValue: `Known portion of ${label.toLowerCase()}` }),
  ...fields(prefix, 'count', { missingRows: 'Rows missing the input value' }),
]);
const afterSalesPaths = [
  ...publishedPaths, 'processedAt',
  ...paths('queryEcho.', 'terms[] marketIds[] productKeys[].sourceAccount productKeys[].marketId productKeys[].asin startDate endDate stars[] returnReasons[] healths[] sort.field sort.direction'),
  ...paths('rows[].', 'rowKey batchId id asin marketId productName categoryName'),
];
const voiceFields = [
  ...fields('rows[].', 'ratio', { ncxRate: 'Negative experience rate in percentage points',
    mostCommonReturnReasonBucketPercent: 'Published percentage for the leading return reason' }),
  ...fields('rows[].', 'count', {
    ncxCount: 'Negative customer experiences', orderCount: 'Orders in the snapshot',
    mostCommonReturnReasonBucketCount: 'Count for the leading return reason',
  }, unverified),
  ...fields('rows[].returnReasonBuckets[].', 'count', { count: 'Published reason count' }, unverified),
  ...fields('rows[].returnReasonBuckets[].', 'ratio', { percent: 'Published reason percentage' }),
];

function inventoryAndPromotion(legacy) {
  const skuTotals = domesticSkuQuantities.flatMap(name => [
    ...fields(`rows[].totals.${name}.`, 'by-row unit', { sum: legacy.domestic_inventory.fields.find(field =>
      field.id === `rows[].quantities.${name}`).meaning }),
    ...fields(`rows[].totals.${name}.`, 'count', { reported: 'Warehouse rows reporting the balance', missing: 'Warehouse rows missing the balance' }),
  ]);
  return [
    [{ id: 'domestic_inventory_skus', version: 1, title: 'Domestic inventory by SKU',
      description: 'Read one current domestic stock snapshot grouped by SKU with warehouse details. Page sizes are 25, 50, 100 or 200.',
      grain: 'One source account and SKU per row, with the matched warehouse rows nested inside it.',
      time: snapshotTime, paging: stockPaging, freshness: reportFreshness,
      fields: [...pagingFields, ...skuTotals, ...fields('rows[].', 'count', { warehouseCount: 'Warehouse rows in the group' }),
        ...legacy.domestic_inventory.fields.filter(field => field.id.startsWith('rows[].quantities.'))
          .map(field => ({ ...field, id: field.id.replace('rows[].', 'rows[].warehouses[].') }))],
      notAdditive: 'Balances, reservations and plan, order or purchase quantities can overlap. SKU totals already include their warehouse rows.',
      gaps: ['Mixed or missing units leave group sums unknown. Cost currency and landed cost are unverified.'],
    }, [...publishedPaths, ...inventoryEcho, ...paths('rows[].', 'groupKey sourceAccount sku productName brandName unit unitConflict'),
      ...paths('rows[].warehouses[].', 'rowKey batchId sourceCreatedAt sourceUpdatedAt snapshotPublishedAt'),
      ...paths('rows[].warehouses[].identity.', 'sourceAccount warehouseId warehouseName warehouseCountry sku msku asin fnsku productId productName brandName categoryCode categoryName categoryMatched categoryState ownerId ownerName productState unit')]],
    [{ id: 'fba_daily_ledger', version: 1, title: 'FBA daily ledger',
      description: 'Read up to 366 inclusive ledger days ending before today in Asia/Shanghai. Page sizes are 25, 50, 100 or 200.',
      grain: 'One published daily ledger row in the source account, warehouse, product and disposition scope.',
      time: { basis: 'Ledger reportDate', maxSpanDays: 366 }, paging: stockPaging, freshness: reportFreshness,
      fields: [...ledgerFields, ...fields('rows[].quantities.', 'by-row unit', quantityLabels(dailyLedgerQuantities), unverified)],
      notAdditive: 'Daily balances repeat stock across dates, and ledger quantities lack a published unit.',
      gaps: ['A date outside published account or warehouse coverage is unknown. Historical product category and owner are unavailable.'],
    }, ledgerPaths],
    [{ id: 'fba_movements', version: 1, title: 'FBA inventory movements',
      description: 'Read up to 366 inclusive movement days ending before today in Asia/Shanghai. Page sizes are 25, 50, 100 or 200.',
      grain: 'One published inventory movement event row per source event identity.',
      time: { basis: 'Movement reportDate', maxSpanDays: 366 }, paging: stockPaging, freshness: reportFreshness,
      fields: [...ledgerFields, ...fields('rows[].quantities.', 'by-row unit', quantityLabels(movementQuantities), unverified)],
      notAdditive: 'The DTO does not establish a common unit or disjoint movement and reconciliation quantities.',
      gaps: ['Missing scope dates are unknown. The source does not publish movement units.'],
    }, [...ledgerPaths, ...paths('rows[].', 'eventType reason referenceId fulfillmentCenter')]],
    [{ id: 'inventory_aging', version: 1, title: 'Inventory aging',
      description: 'Read unpaged current FBA aging for shop all/AZ01/AZ12 and region all/UK/EU. Over-90 and over-180 ratios divide aged quantity by selling quantity (available plus reserved).',
      grain: 'One scoped stock summary, with independent age-bucket and category views.',
      time: snapshotTime, paging: { rowsPerPage: null }, freshness: reportFreshness,
      fields: [...agingMetrics, ...fields('', 'count', { rowCount: 'Inventory rows behind the snapshot' }),
        ...fields('quality.', 'count', { ageBalanceMismatchRows: 'Rows with inconsistent balances', missingSkuRows: 'Rows missing a SKU' }),
        ...fields('summary.', 'ratio', { over90Ratio: 'Fraction of sellable stock over 90 days', over180Ratio: 'Fraction of sellable stock over 180 days' }),
        ...fields('summary.', 'count', { over90SkuCount: 'SKUs with stock over 90 days', over180SkuCount: 'SKUs with stock over 180 days' }),
        ...fields('buckets[].', 'days', { minDays: 'Lowest age in the bucket', maxDays: 'Highest age in the bucket' }),
        ...fields('categories[].', 'count', { skuCount: 'SKUs with stock over 90 days in the category' }, unverified)],
      notAdditive: 'Aging buckets and category views describe the same current stock. Over-90 and over-180 categories overlap.',
      gaps: ['Missing costs, SKU identities and age-balance mismatches can make the reported values incomplete. A ratio is null if its inputs are incomplete or selling quantity is nonpositive.'],
    }, [...publishedPaths, ...paths('', 'queryEcho.shop queryEcho.region currency unit buckets[].key categories[].categoryCode categories[].categoryName')]],
    [{ id: 'promotion_calendar', version: 1, title: 'Promotion calendar',
      description: 'Read one calendar month or the rolling default window from yesterday through 28 days ahead. Page sizes are 25, 50 or 100.',
      grain: 'One source account, marketplace and ASIN group per row. totalGroups counts groups before paging; activityCount counts distinct matching activities across groups.',
      time: { basis: 'Source calendar date', maxSpanDays: 31 }, paging: { ...reviewPaging, rowsPerPage: 25 },
      freshness: { source: 'sources[].publishedAt reports the latest publication per promotion kind.' },
      fields: [...fields('', 'count', { totalGroups: 'Matching account, marketplace and ASIN groups',
        activityCount: 'Distinct matching activities', undatedActivityCount: 'Distinct matching activities with a date issue' }),
      ...fields('queryEcho.', 'count', { page: 'One-based page number', pageSize: 'Groups per page' }),
      ...fields('sources[].', 'count', { activityCount: 'Distinct matching activities from this source' }, unverified),
      ...fields('rows[].events[].', 'by-row unit', { discount: 'Published discount in its recorded type or currency' }, unverified)],
      notAdditive: 'An activity can recur across ASIN groups. Discount types and currencies can differ.',
      gaps: ['Promotion (046) and Prime discount (047) name, date and discount fields are unmapped. Eligible undated activities can be listed with a date issue and no assigned calendar day.'],
    }, [...paths('', 'startDay endDay businessDate completeness dateBasis'),
      ...paths('queryEcho.', 'month kind sourceAccount marketId asin statuses'),
      ...paths('sources[].', 'kind publishedAt mappingConfirmed'),
      ...paths('shops[].', 'sourceAccount marketId name country'),
      ...paths('rows[].', 'key sourceAccount marketId shopName country asin'),
      ...paths('rows[].events[].', 'key activityKey kind sourceId activityId name sourceAccount marketId shopName country asin msku productTitle status startsAt endsAt startDay endDay dateIssue discountType discountCurrency dealType sourceUpdatedAt observedAt mappingConfirmed statusGroup')]],
  ];
}

function afterSalesDatasets() {
  const freshness = { source: 'asOf is the latest publication and processedAt is the latest projection time.' };
  const time = { basis: 'Source calendar date', maxSpanDays: 366 };
  const eventDescription = 'An optional date filter requires both ISO dates, spans at most 366 inclusive days and ends by today in Asia/Shanghai. Page sizes are 25, 50 or 100.';
  const historyGap = 'Complete historical coverage is unverified.';
  return [
    [{ id: 'after_sales_returns', version: 1, title: 'After-sales returns',
      description: `Read published customer returns by source return day (returnDate). ${eventDescription}`,
      grain: 'One published customer return order row.',
      time: { ...time, dateField: 'returnDate' }, paging: reviewPaging, freshness,
      fields: [...pagingFields, ...fields('rows[].', 'by-row unit', { quantity: 'Quantity returned on this row' }, unverified)],
      notAdditive: 'Returned quantities lack published source-account and unit identity on the response row.',
      gaps: [historyGap, 'Return quantities cannot be safely summed across response rows.'],
    }, [...afterSalesPaths, ...paths('rows[].', 'sku spu msku fnsku reason status orderId createTime returnDate updateTime disposition listingTitle purchaseDate variationAsin returnDateTime customerComments')]],
    [{ id: 'after_sales_reviews', version: 1, title: 'After-sales reviews',
      description: `Read published product reviews by source review day (reviewDate). ${eventDescription}`,
      grain: 'One published review row.',
      time: { ...time, dateField: 'reviewDate' }, paging: reviewPaging, freshness,
      fields: [...pagingFields, ...fields('rows[].', 'rating', { star: 'Published review star rating', starFinal: 'Published final star rating' }),
        ...fields('rows[].', 'count', { helpfulNum: 'Published helpfulness votes' }, unverified)],
      notAdditive: 'Ratings are non-additive. Helpful votes lack verified cross-row provenance.',
      gaps: [historyGap, 'Star fields preserve source values without inventing code mappings.'],
    }, [...afterSalesPaths, ...paths('rows[].', 'reviewId title content product reviewDate updateDate createTime listingTitle countryName sellingManagerName verified existImage existVideo state result')]],
    [{ id: 'after_sales_buyer_voice', version: 1, title: 'After-sales buyer voice',
      description: 'Read the current buyer voice snapshot with optional health and exact product filters. This endpoint takes no date range. Page sizes are 25, 50 or 100.',
      grain: 'One published product and market buyer voice snapshot row, with nested review and return evidence.',
      time: snapshotTime, paging: reviewPaging, freshness, fields: [...pagingFields, ...voiceFields],
      notAdditive: 'Rates, snapshot counts and nested reason buckets can overlap across products or publications.',
      gaps: ['This endpoint reads one current snapshot. The source does not establish a disjoint counting population across response rows.'],
    }, [...afterSalesPaths, ...paths('rows[].', 'sku msku fnsku marketName itemName pcxHealth lastUpdate updateTime mostCommonReturnReasonBucket productReviews[].title productReviews[].comment returnComments[].memo returnComments[].orderId returnComments[].returnTime returnSummaries[].comment returnSummaries[].orderId returnReasonBuckets[].returnReason')]],
  ];
}

export function catalogBatch2A(legacy) {
  const sales = legacy.sales;
  const transit = legacy.fba_transit;
  const salesFields = sales.fields.filter(field => field.id.endsWith('.value'));
  const definitions = [
    [{ ...sales, id: 'sales', version: 2, title: 'Sales reports',
      description: 'Read salesAnalysis at the asin dimension or productAnalyzeMultiIndex at the source dimension. Each request selects one report, with optional comparison and up to 200 rows per page.',
      grain: 'One source-account, marketplace, product identity and currency per row in the selected sales report.',
      time: reportTime, paging: reportPaging,
      fields: [...sales.fields, ...conversionFields,
        ...fields('sourceCoverage.datesCovered.', 'days', { coveredDays: 'Covered report days', expectedDays: 'Requested report days' }),
        ...['rows', 'totals'].flatMap(collection =>
        changeFields(`${collection}[].comparison.`, salesFields.filter(field => field.id.startsWith(collection))))],
    }, [...shared, ...comparison,
      ...paths('sourceCoverage.', 'sourceId fieldsAvailable[] fieldsMissing[].field fieldsMissing[].reason datesCovered.expected.start datesCovered.expected.end datesCovered.missingDates[] asOf'),
      ...paths('rows[].identity.', 'sourceId sourceAccount shopId siteId marketId asin sku owner currency'),
      'totals[].currency',
      ...['rows', 'totals'].flatMap(collection => [
        ...states(`${collection}[].metrics.`, metricNames.sales),
        ...changePaths(`${collection}[].comparison.`, metricNames.sales),
      ])]],
    [{ id: 'order_time', version: 1, title: 'Order time',
      description: 'Read merged and per-site order distributions for a week, month or year range. Country codes select shops. Week periods require 4, 8 or 12 weeks.',
      grain: 'Orders and units binned by market-local purchase weekday and hour. Totals include missingHour; cells, hourly and weekday lists use observations with a known hour.',
      time: { basis: 'Market-local purchase day and hour', maxSpanDays: null, weeks: [4, 8, 12] },
      paging: { rowsPerPage: null }, freshness: reportFreshness, fields: orderFields,
      notAdditive: 'Merged, per-site, weekday, hour and comparison distributions describe overlapping views. Sum only within a single disjoint list. The total already includes missingHour.',
      gaps: ['Promotion exclusion uses hardcoded 2025–2026 Europe dates.', 'Publication coverage is reported as unknown.'],
    }, orderPaths],
    [{ id: 'ads_campaigns', version: 1, title: 'Advertising campaigns',
      description: 'Read campaign rows with source account and published currency totals, with campaign, advertised ASIN and SKU filters, optional comparisons, and budget usage.',
      grain: 'One campaign, marketplace, ad type, source account and currency per row.',
      time: reportTime, paging: reportPaging, freshness: reportFreshness,
      fields: [...reportFields, ...identityFields('rows[].identity.'), ...adsRowFields, ...adTotalFields, ...usageFields,
        ...changeFields('rows[].comparison.', adsRowFields.filter(field => !metricNames.shares.includes(field.id.split('.').at(-2)))),
        ...changeFields('totals[].comparison.', adTotalFields.filter(field => field.id.endsWith('.value'))),
        ...fields('comparisonCohort.', 'count', { campaignsWithPreviousData: 'Campaigns with previous-period facts' })],
      notAdditive: 'Campaign row metrics are non-summable. Published currency totals already roll up accounts. Budget snapshots, averages and ratios are non-additive.',
      gaps: ['A null row sourceAccount leaves the account unknown. Published currency totals can include only known values when an input is missing.'],
    }, [...shared, ...comparison, ...identity('rows[].identity.'), 'rows[].sourceAccount', ...states('rows[].metrics.', adsRowNames),
      ...totalsPaths('totals[].'), ...usagePaths, ...changePaths('rows[].comparison.', metricNames.ads),
      ...changePaths('totals[].comparison.', metricNames.ads)]],
    [{ id: 'ads_campaign_detail', version: 1, title: 'Advertising campaign detail',
      description: 'Read one campaign header with optional trend and aggregation scope across all matching source accounts for the requested marketplace and campaign, or a paged report subset. Products and keywords accept page sizes 1–200. Ad groups, targets, search terms and placements accept 25, 50 or 100.',
      grain: 'One campaign header or one row at the selected report subset grain.',
      time: reportTime, paging: { rowsPerPage: null, subsetDefault: 50, productKeywordMax: 200, workflowPageSizes: [25, 50, 100] },
      freshness: reportFreshness, fields: detailFields,
      notAdditive: 'The header overview already aggregates all matching source accounts. Report subsets and rolling search-term windows can overlap, and detail row metrics are non-summable.',
      gaps: ['The header identifies the market and campaign aggregation scope. Its overview can be null when the selected interval has no facts. Some report rows lack source-account or currency evidence.'],
    }, detailPaths],
    [{ ...transit, id: 'fba_transit', version: 2,
      description: 'Read observed shipments by received date. The overlapping 30- and 60-day summaries average calendar transit days over valid shipments, with one weight per shipment. Detail rows can include excluded observations with a reason. Page size can be 25, 50 or 100.',
      time: { ...transit.time, basis: 'Observed receipt calendar day' },
      paging: { ...transit.paging, allowedPageSizes: [25, 50, 100] },
      fields: transit.fields.map(field => ({ ...field, id: field.id.replace(/^query\./, 'queryEcho.') })),
      gaps: ['Detail pages include dated observations with invalid transit evidence when they match the filters. Observations without a receipt date are counted separately in quality. Coverage is observed only.'],
    }, [...paths('', 'warnings[] queryEcho.endDate queryEcho.region queryEcho.mode freshness.processedAt freshness.shipmentSourceAt freshness.deliverySourceAt freshness.coverage'),
      ...paths('definition.', 'startField endField unit weighting dateBasis'),
      ...paths('rows[].', 'sourceAccount shipmentId shipmentName country region mode deliveryCodes[] transportName shippedDate receivedDate exclusionReason'),
      ...paths('summary[].', 'region mode')]],
  ];
  return [...definitions, ...inventoryAndPromotion(legacy), ...afterSalesDatasets()].map(([definition, projection]) => ({
    dataset: { ...definition, inputSchema: schemas[definition.id] }, projection,
  }));
}
