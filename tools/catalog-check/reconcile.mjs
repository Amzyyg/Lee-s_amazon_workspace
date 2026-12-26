import { createInterface } from 'node:readline';
import { isDeepStrictEqual as equal } from 'node:util';
import { listDatasets, readDataset } from '../../agent/catalog.mjs';
import { catalogBatch2A } from '../../agent/catalog-batch2a.mjs';
import { domesticSkuQuantities } from '../../agent/catalog-queries.mjs';

const page = { page: 1, pageSize: 25 };
const dates = { startDate: '2026-12-23', endDate: '2026-12-24' };
const dated = { ...dates, ...page };
const report = { ...dated, displayCurrency: 'original', comparisonEnabled: false };
const inputs = {
  sales: { ...report, source: 'salesAnalysis' },
  order_time: { periodMode: 'week', weeks: 4, compare: 'none' },
  ads_campaigns: report,
  ads_campaign_detail: { ...dates, displayCurrency: 'original', includeTrend: false },
  fba_transit: { ...page, endDate: dates.endDate, windowDays: 30 },
  domestic_inventory_skus: page,
  fba_daily_ledger: dated,
  fba_movements: dated,
  inventory_aging: { shop: 'all', region: 'all' },
  promotion_calendar: { ...page, month: '2026-12' },
  after_sales_returns: dated,
  after_sales_reviews: { ...page, startDate: '2026-11-27', endDate: '2026-12-24' },
  after_sales_buyer_voice: page,
};
const legacy = Object.fromEntries(listDatasets().filter(d => d.version === 1).map(d => [d.id, d]));
const batch = catalogBatch2A(legacy);
const paths = new Map(batch.map(({ dataset, projection }) =>
  [dataset.id, new Set([...projection, ...dataset.fields.map(f => f.id)])]));
const metrics = new Map(batch.map(({ dataset }) => [dataset.id, new Set(dataset.fields.map(f => f.id))]));
const descriptions = {
  domestic_inventory_skus: new Set(['rows[].productName', 'rows[].warehouses[].identity.productName']),
  after_sales_reviews: new Set(['rows[].title', 'rows[].content', 'rows[].listingTitle', 'rows[].productName']),
  after_sales_buyer_voice: new Set(['rows[].itemName', 'rows[].productName', 'rows[].productReviews[].title',
    'rows[].productReviews[].comment', 'rows[].returnComments[].memo', 'rows[].returnSummaries[].comment']),
};
const numeric = v => typeof v === 'number' ? Number.isFinite(v) :
  typeof v === 'string' && /^[+-]?\d+(?:\.\d+)?$/.test(v);

function lossReason(id, path) {
  if (metrics.get(id).has(path)) return 'METRIC';
  if (/\.(?:groupKey|rowKey|sourceAccount|sku|msku|fnsku|asin|id|\w+Id)$/.test(path)) return 'IDENTIFIER';
  if (descriptions[id].has(path)) return 'CLIPPING';
  return 'METADATA';
}

function textChange(summary, path, before, after, data) {
  if (!descriptions[summary.id].has(path) || !data.truncated || typeof before !== 'string') return false;
  const redact = before.includes('a'.repeat(64)) || before.includes('offline-catalog-comparison') ||
    /yfn_admin_session|x-yfn-local-key|https?:\/\/|[\x00-\x1f]/i.test(before);
  if (redact && data.missingEvidence === true && after === null) summary.textRedacted++;
  else if (!redact && before.length > 200 && after === before.slice(0, 200)) summary.textClipped++;
  else return false;
  return true;
}

const domesticCounts = {
  verifiedGroups: 0, verifiedWarehouseRows: 0, reportedValues: 0, verifiedSums: 0,
  suppressedSums: 0, missingUnitGroups: 0, mixedUnitGroups: 0,
};

function sumAgrees(values, sum) {
  const parts = [...values, sum].map(value => value.split('.'));
  const scale = Math.max(...parts.map(([, fraction = '']) => fraction.length));
  const integers = parts.map(([whole, fraction = '']) => BigInt(whole + fraction.padEnd(scale, '0')));
  const expected = integers.pop();
  return integers.reduce((total, value) => total + value, 0n) === expected;
}

function domesticIssue(rows, summary) {
  const key = v => typeof v === 'string' && v.trim().length > 0;
  const decimal = v => typeof v === 'string' && numeric(v);
  const groupKeys = new Set(), pairs = new Set(), warehouseKeys = new Set();
  function groupIssue(row) {
    if (!key(row.groupKey) || !key(row.sourceAccount) || !key(row.sku)) return 'IDENTIFIER';
    const pair = JSON.stringify([row.sourceAccount, row.sku]);
    if (groupKeys.has(row.groupKey) || pairs.has(pair)) return 'IDENTIFIER';
    groupKeys.add(row.groupKey);
    pairs.add(pair);
    if (!Array.isArray(row.warehouses) || !row.warehouses.length ||
        row.warehouseCount !== row.warehouses.length) return 'SHAPE';

    // SQL btrim removes spaces before the case-sensitive distinct count.
    // The response then trims whitespace from the one fully reported unit.
    const variants = new Set();
    let missing = false;
    for (const warehouse of row.warehouses) {
      const identity = warehouse.identity;
      if (!key(warehouse.rowKey) || warehouseKeys.has(warehouse.rowKey) || !key(identity?.warehouseId) ||
          identity.sourceAccount !== row.sourceAccount || identity.sku !== row.sku) return 'IDENTIFIER';
      warehouseKeys.add(warehouse.rowKey);
      if (identity.unit !== null && typeof identity.unit !== 'string') return 'UNIT';
      const unit = identity.unit?.replace(/^ +| +$/g, '');
      if (unit) variants.add(unit);
      else missing = true;
    }
    const mixed = variants.size > 1;
    const single = variants.size === 1 ? variants.values().next().value.replace(/^\p{White_Space}+|\p{White_Space}+$/gu, '') : null;
    if (!mixed && !single) missing = true;
    const effective = missing || mixed ? null : single;
    if (missing) summary.missingUnitGroups++;
    if (mixed) summary.mixedUnitGroups++;
    if (row.unitConflict !== mixed || row.unit !== effective) return 'UNIT';

    let reportedValues = 0, verifiedSums = 0, suppressedSums = 0;
    for (const name of domesticSkuQuantities) {
      const total = row.totals?.[name];
      const values = row.warehouses.map(w => w.quantities?.[name]).filter(v => v !== null);
      if (!total || total.reported !== values.length || total.missing !== row.warehouseCount - values.length ||
          !values.every(decimal)) return 'METRIC';
      reportedValues += values.length;
      if (effective === null || !values.length) {
        if (total.sum !== null) return 'SUM';
        suppressedSums++;
      } else {
        if (!decimal(total.sum) || !sumAgrees(values, total.sum)) return 'SUM';
        verifiedSums++;
      }
    }
    if (!reportedValues) return 'EVIDENCE';
    summary.verifiedGroups++;
    summary.verifiedWarehouseRows += row.warehouseCount;
    summary.reportedValues += reportedValues;
    summary.verifiedSums += verifiedSums;
    summary.suppressedSums += suppressedSums;
  }
  let issue;
  for (const row of rows) {
    const problem = groupIssue(row);
    issue ??= problem;
  }
  return issue;
}

function sampleIssue(id, rows, summary) {
  if (id === 'domestic_inventory_skus') return domesticIssue(rows, summary);
  const key = v => typeof v === 'string' && v.trim().length > 0;
  for (const row of rows) {
    if (!key(row.rowKey)) return 'IDENTIFIER';
    if (id === 'after_sales_reviews' ? !numeric(row.star) :
        !numeric(row.orderCount) || !numeric(row.ncxRate)) return 'EVIDENCE';
  }
}

function firstCampaign(rows) {
  const allowed = value => typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._@+-]{0,127}$/.test(value);
  for (const { identity } of rows) {
    const { marketId, campaignId } = identity;
    if (allowed(marketId) && allowed(campaignId)) return { marketId, campaignId };
  }
}

function sampleSize(id, raw) {
  if (id === 'order_time') return raw.current.total.orders;
  if (id === 'inventory_aging') return raw.rowCount;
  if (id === 'ads_campaign_detail') return raw.item.overview === null ? 0 : 1;
  return raw.rows.length;
}

function orderTotals(current) {
  if (current.byHour.length !== 24 || current.byWeekday.length !== 7) return false;
  return ['orders', 'units'].every(key => [current.byHour, current.byWeekday].every(bins =>
    Number.isSafeInteger(current.total[key]) && Number.isSafeInteger(current.missingHour[key]) &&
    bins.every(bin => Number.isSafeInteger(bin[key])) &&
    bins.reduce((sum, bin) => sum + bin[key], current.missingHour[key]) === current.total[key]));
}

// Require business values independently of the catalog metadata used for full path coverage.
function evidence(id, data) {
  const key = v => typeof v === 'string' && v.length > 0;
  const totals = (items, name) => items?.some(t => key(t.currency) && numeric(t.metrics?.[name]?.value));
  const rows = data.rows;
  switch (id) {
    case 'order_time': return data.current.total.orders > 0 && data.sites.some(s => key(s.code));
    case 'inventory_aging': return key(data.currency) && numeric(data.summary.inventoryValue.knownValue) &&
      data.buckets.some(b => key(b.key) && numeric(b.quantity.knownValue));
    case 'ads_campaign_detail': return totals(data.item.overview.totals, 'cost');
    case 'sales': return totals(data.totals, 'sales') && rows.some(r =>
      key(r.identity.asin) && key(r.identity.sourceAccount) && numeric(r.metrics.sales.value));
    case 'ads_campaigns': return totals(data.totals, 'cost') &&
      rows.every(r => key(r.sourceAccount) && key(r.identity.marketId) && key(r.identity.campaignId)) &&
      rows.some(r => numeric(r.metrics.cost.value));
    case 'fba_transit': return rows.some(r => key(r.shipmentId) && numeric(r.transitDays)) &&
      data.summary.some(s => key(s.region) && numeric(s.days30.count) && numeric(s.days60.count));
    case 'fba_daily_ledger': return rows.some(r => key(r.rowKey) && key(r.identity.sourceAccount) &&
      numeric(r.quantities.endingBalance));
    case 'fba_movements': return rows.some(r => key(r.rowKey) && key(r.eventType) && numeric(r.quantities.quantity));
    case 'promotion_calendar': return data.activityCount > 0 && rows.some(r =>
      key(r.asin) && r.events.some(e => key(e.kind) && key(e.activityKey)));
    case 'after_sales_returns': return rows.some(r => key(r.rowKey) && numeric(r.quantity));
    case 'after_sales_reviews': return rows.some(r => key(r.rowKey) && numeric(r.star));
    case 'after_sales_buyer_voice': return rows.some(r => key(r.rowKey) && numeric(r.orderCount) && numeric(r.ncxRate));
  }
}

function compare(summary, raw, data, campaign) {
  const { id } = summary;
  const diagnostic = Object.hasOwn(descriptions, id);
  if (id === 'domestic_inventory_skus') Object.assign(summary, domesticCounts);
  if (diagnostic) Object.assign(summary, { textClipped: 0, textRedacted: 0 });
  function incomplete(reason) {
    if (diagnostic) summary.reason = reason;
    return 'INCOMPLETE';
  }
  if (diagnostic && (!Array.isArray(raw.rows) || !Array.isArray(data.rows))) return incomplete('SHAPE');
  const sample = sampleSize(id, raw);
  if (!Number.isSafeInteger(sample) || sample < 0) return incomplete('SHAPE');
  summary.sample = sample;
  if (!['ads_campaign_detail', 'order_time', 'inventory_aging'].includes(id)) {
    const total = id === 'promotion_calendar' ? raw.totalGroups : raw.total;
    if (!Number.isSafeInteger(total) || total < 0 || sample !== Math.min(total, 25)) return incomplete('SHAPE');
    summary.pageLimited = total > sample;
  }
  let path, lost, mismatch = false;
  function visit(before, after, parts, index) {
    if (index === parts.length || before === null || after === null) {
      if (before === after) {
        if (index === parts.length && before !== null) {
          if (diagnostic && metrics.get(id).has(path) && !numeric(before)) lost ??= 'METRIC';
          else summary.checked++;
        }
      } else if (diagnostic && index === parts.length && textChange(summary, path, before, after, data)) {
        return;
      } else if (data.truncated && typeof before === 'string' &&
          (after === null || (before.length > 200 && after === before.slice(0, 200)))) {
        lost ??= diagnostic ? lossReason(id, path) : 'CLIPPING';
      }
      else mismatch = true;
      return;
    }
    const part = parts[index];
    if (part === '[]') {
      if (!Array.isArray(before) || !Array.isArray(after) || after.length > before.length) mismatch = true;
      else {
        if (after.length < before.length) lost ??= 'SHAPE';
        after.forEach((value, i) => visit(before[i], value, parts, index + 1));
      }
    } else if (part === '*') {
      if (!equal(Object.keys(before), Object.keys(after))) lost ??= 'SHAPE';
      else for (const k of Object.keys(before)) visit(before[k], after[k], parts, index + 1);
    } else if (Object.hasOwn(before, part)) {
      if (!Object.hasOwn(after, part)) lost ??= diagnostic && index === parts.length - 1 ?
        lossReason(id, path) : 'SHAPE';
      else visit(before[part], after[part], parts, index + 1);
    } else if (Object.hasOwn(after, part)) mismatch = true;
  }
  for (path of paths.get(id)) visit(raw, data, path.replaceAll('[]', '.[]').split('.'), 0);
  if (mismatch) return 'MISMATCH';
  if (lost) return incomplete(lost);
  const changedText = diagnostic && summary.textClipped + summary.textRedacted > 0;
  if (data.truncated !== (summary.pageLimited || changedText)) return incomplete('CLIPPING');
  if (!summary.checked || data.completeness === 'unavailable') return incomplete('EVIDENCE');
  if (id === 'order_time' && !orderTotals(data.current)) return 'MISMATCH';
  if (id === 'ads_campaigns' && raw.rows.some((row, i) =>
    !Object.hasOwn(row, 'sourceAccount') || row.sourceAccount !== data.rows[i].sourceAccount)) return 'MISMATCH';
  if (id === 'ads_campaign_detail') {
    const scope = { ...campaign, allMatchingSourceAccounts: true };
    if (!equal(raw.aggregationScope, scope) || !equal(data.aggregationScope, scope) ||
        data.item.identity.marketId !== campaign.marketId ||
        data.item.identity.campaignId !== campaign.campaignId) return 'MISMATCH';
  }
  if (sample === 0) return 'EMPTY';
  if (diagnostic) {
    const issue = sampleIssue(id, data.rows, summary);
    if (issue) return incomplete(issue);
  }
  if (id === 'domestic_inventory_skus') {
    if (!summary.reportedValues || summary.verifiedGroups !== sample) return incomplete('EVIDENCE');
    if (summary.missingUnitGroups || summary.mixedUnitGroups) return 'SOURCE_UNIT_GAP';
  } else if (!evidence(id, data)) return incomplete('EVIDENCE');
  return changedText ? 'METRICS_MATCH_TEXT_CLIPPED' : 'MATCH';
}

async function reconcile(record, bytes, campaign) {
  const { id, version } = record;
  const summary = { id, state: 'REQUEST_MISMATCH', sample: 0, checked: 0, pageLimited: false };
  if (id === 'domestic_inventory_skus') Object.assign(summary, domesticCounts);
  if (Object.hasOwn(descriptions, id)) Object.assign(summary, { textClipped: 0, textRedacted: 0 });
  if (record.status) {
    summary.state = { blocked: 'BLOCKED', reader_error: 'READER_ERROR', query_error: 'QUERY_ERROR',
      no_campaign: campaign ? 'MISMATCH' : 'NO_CAMPAIGN' }[record.status];
    return summary;
  }
  let called = false;
  const params = id === 'ads_campaign_detail' ? { ...inputs[id], ...campaign } : inputs[id];
  try {
    const { data } = await readDataset({ id, version, params }, {
      cookie: 'yfn_admin_session=' + 'a'.repeat(64), localKey: 'offline-catalog-comparison',
      fetchImpl: async (href, request) => {
        const url = new URL(href);
        const entries = Array.from(url.searchParams);
        if (called || url.origin !== 'http://127.0.0.1:5080' || url.username || url.password || url.hash ||
            request.redirect !== 'error' || request.method !== record.method || url.pathname !== record.path ||
            entries.length !== Object.keys(record.query).length || !equal(Object.fromEntries(entries), record.query) ||
            !equal(request.body === undefined ? null : JSON.parse(request.body), record.body)) throw new Error();
        called = true;
        return new Response(bytes, { headers: { 'Content-Type': 'application/json' } });
      },
    });
    if (called) summary.state = compare(summary, JSON.parse(bytes.toString('utf8')), data, campaign);
  } catch {
    if (called) {
      summary.state = 'INCOMPLETE';
      if (Object.hasOwn(descriptions, id)) summary.reason = 'SHAPE';
    }
  }
  return summary;
}

function fixtures() {
  const envelope = { ...page, count: 1, total: 1 };
  const account = { sourceAccount: 'test' };
  const identity = { marketId: 'UK', campaignId: 'test-1' };
  const metric = { value: '12.30', state: 'present' };
  const total = { currency: 'GBP', metrics: { cost: metric }, campaignCount: 1 };
  const count = { orders: 1, units: 2 };
  const bins = n => Array.from({ length: n }, (_, i) => i ? { orders: 0, units: 0 } : count);
  const current = { byHour: bins(24), byWeekday: bins(7), total: { orders: 2, units: 4 }, missingHour: count };
  const amount = { value: null, knownValue: '3', missingRows: 1 };
  const rowKey = 'test-row';
  return {
    sales: { ...envelope, rows: [{ identity: { ...account, asin: 'B012345678' }, metrics: { sales: metric } }],
      totals: [{ currency: 'GBP', metrics: { sales: metric } }] },
    order_time: { current, sites: [{ code: 'GB', current: { total: current.total, missingHour: count } }] },
    ads_campaigns: { ...envelope, totals: [total], rows: [{ ...account, identity, metrics: total.metrics }] },
    ads_campaign_detail: { ...envelope, pageSize: 1, rows: [], item: { identity, overview: { totals: [total] } },
      aggregationScope: { ...identity, allMatchingSourceAccounts: true } },
    fba_transit: { queryEcho: page, total: 1, rows: [{ shipmentId: 'shipment', transitDays: 2 }],
      summary: [{ region: 'UK', days30: { count: 1 }, days60: { count: 1 } }] },
    domestic_inventory_skus: { ...envelope, rows: [{ ...account, groupKey: 'group', sku: 'sku',
      unit: 'pcs', unitConflict: false, warehouseCount: 1,
      totals: Object.fromEntries(domesticSkuQuantities.map(name => [name, { sum: '5', reported: 1, missing: 0 }])),
      warehouses: [{ rowKey, identity: { ...account, sku: 'sku', warehouseId: '1', unit: 'pcs' },
        quantities: Object.fromEntries(domesticSkuQuantities.map(name => [name, '5'])) }] }] },
    fba_daily_ledger: { ...envelope, rows: [{ rowKey, identity: account, quantities: { endingBalance: '5' } }] },
    fba_movements: { ...envelope, rows: [{ rowKey, eventType: 'Receipt', quantities: { quantity: '2' } }] },
    inventory_aging: { currency: 'CNY', rowCount: 1, summary: { inventoryValue: amount },
      buckets: [{ key: 'age', quantity: amount }] },
    promotion_calendar: { queryEcho: page, totalGroups: 1, activityCount: 1,
      rows: [{ asin: 'B012345678', events: [{ kind: 'deal', activityKey: 'a', discount: '15' }] }] },
    after_sales_returns: { ...envelope, rows: [{ rowKey, quantity: '2' }] },
    after_sales_reviews: { ...envelope, rows: [{ rowKey, star: '4', starFinal: null }] },
    after_sales_buyer_voice: { ...envelope, rows: [{ rowKey, orderCount: '2', ncxRate: '0' }] },
  };
}

async function textChecks(record, fixture) {
  const { id } = record;
  const inventory = id === 'domestic_inventory_skus';
  const reviews = id === 'after_sales_reviews';
  const raw = structuredClone(fixture);
  raw.asOf = '2026-12-24';
  const row = raw.rows[0];
  row.productName = 'x'.repeat(201);
  const text = inventory ? 'productName' : reviews ? 'content' : 'comment';
  if (!inventory && !reviews) row.productReviews = [{}];
  const target = r => inventory ? r.warehouses[0].identity : reviews ? r : r.productReviews[0];
  target(row)[text] = 'test\ntext';
  const run = value => reconcile(record, Buffer.from(JSON.stringify(value)));
  const partial = await run(raw);
  if (partial.state !== 'METRICS_MATCH_TEXT_CLIPPED' || partial.textClipped !== 1 ||
      partial.textRedacted !== 1 || partial.pageLimited) return false;
  const projected = structuredClone(raw);
  projected.truncated = projected.missingEvidence = true;
  projected.rows[0].productName = row.productName.slice(0, 200);
  target(projected.rows[0])[text] = null;
  function check(change, state, reason) {
    const data = structuredClone(projected);
    change(data, data.rows[0]);
    const result = { id, checked: 0 };
    return compare(result, raw, data) === state && result.reason === reason;
  }
  const key = inventory ? 'sku' : 'rowKey';
  const metric = inventory ? 'sum' : reviews ? 'star' : 'orderCount';
  const container = r => inventory ? r.totals.availableQuantity : r;
  if (!check(data => delete data.asOf, 'INCOMPLETE', 'METADATA') ||
      !check(data => { data.asOf = 'other'; }, 'MISMATCH') ||
      !check(data => data.rows.pop(), 'INCOMPLETE', 'SHAPE') ||
      !check(data => { data.count++; }, 'MISMATCH') ||
      !check((_, r) => delete r[key], 'INCOMPLETE', 'IDENTIFIER') ||
      !check((_, r) => { r[key] = null; }, 'INCOMPLETE', 'IDENTIFIER') ||
      !check((_, r) => { r[key] = 'other'; }, 'MISMATCH') ||
      !check((_, r) => delete container(r)[metric], 'INCOMPLETE', 'METRIC') ||
      !check((_, r) => { container(r)[metric] = null; }, 'INCOMPLETE', 'METRIC') ||
      !check((_, r) => { container(r)[metric] += '.0'; }, 'MISMATCH') ||
      !check((_, r) => { r.productName = 'y'.repeat(200); }, 'MISMATCH') ||
      !check((_, r) => { r.productName = null; }, 'INCOMPLETE', 'CLIPPING') ||
      !check((_, r) => delete r.productName, 'INCOMPLETE', 'CLIPPING') ||
      !check(data => { data.missingEvidence = false; }, 'INCOMPLETE', 'CLIPPING')) return false;
  const empty = await run({ ...page, count: 0, total: 0, rows: [] });
  if (empty.state !== 'EMPTY') return false;
  if (inventory) {
    const unit = structuredClone(raw);
    unit.rows[0].unit = null;
    if ((await run(unit)).reason !== 'UNIT') return false;
  }
  container(row)[metric] = null;
  const missing = await run(raw);
  return missing.state === 'INCOMPLETE' && missing.reason === (inventory ? 'SUM' : 'EVIDENCE');
}

async function domesticChecks(record, raw) {
  const run = (...rows) => reconcile(record, Buffer.from(JSON.stringify({
    ...page, count: rows.length, total: rows.length, rows,
  })));
  function group(sku, units, unit, unitConflict) {
    const row = structuredClone(raw.rows[0]);
    Object.assign(row, { sku, groupKey: 'group-' + sku, unit, unitConflict, warehouseCount: units.length });
    row.warehouses = units.map((value, i) => ({
      rowKey: sku + '-' + i, identity: { sourceAccount: row.sourceAccount, sku, warehouseId: String(i), unit: value },
      quantities: Object.fromEntries(domesticSkuQuantities.map(name => [name, null])),
    }));
    row.warehouses[0].quantities.availableQuantity = '9007199254740993.12';
    row.warehouses[1].quantities.availableQuantity = '-0.020';
    row.warehouses[0].quantities.inventoryQuantity = '0';
    for (const total of Object.values(row.totals)) Object.assign(total, { sum: null, reported: 0, missing: units.length });
    row.totals.availableQuantity = { sum: unit === null ? null : '9007199254740993.1',
      reported: 2, missing: units.length - 2 };
    row.totals.inventoryQuantity = { sum: unit === null ? null : '0', reported: 1, missing: units.length - 1 };
    return row;
  }
  const valid = group('a', [' pcs ', 'pcs'], 'pcs', false);
  const missing = group('b', [null, 'pcs'], null, false);
  const mixed = group('c', ['pcs', 'PCS'], null, true);
  const both = group('d', ['kg', 'g', '   '], null, true);
  const none = group('e', [null, '   '], null, false);
  const intact = await run(valid);
  if (intact.state !== 'MATCH' || intact.verifiedSums !== 2 || intact.suppressedSums !== 9 ||
      intact.reportedValues !== 3 || intact.verifiedWarehouseRows !== 2) return false;
  const gaps = await run(missing, mixed, both, none);
  if (gaps.state !== 'SOURCE_UNIT_GAP' || gaps.missingUnitGroups !== 3 || gaps.mixedUnitGroups !== 2 ||
      gaps.verifiedGroups !== 4 || gaps.verifiedWarehouseRows !== 9 || gaps.verifiedSums !== 0 ||
      gaps.suppressedSums !== 44 || gaps.reportedValues !== 12) return false;
  const combined = await run(valid, missing);
  if (combined.state !== 'SOURCE_UNIT_GAP' || combined.verifiedSums !== 2 ||
      combined.suppressedSums !== 20 || combined.missingUnitGroups !== 1 || combined.mixedUnitGroups !== 0) return false;
  for (const [source, change, reason] of [
    [missing, r => { r.totals.availableQuantity.sum = '0'; }, 'SUM'],
    [mixed, r => { r.totals.inventoryQuantity.sum = '0'; }, 'SUM'],
    [valid, r => { r.totals.reservedQuantity.sum = '0'; }, 'SUM'],
    [valid, r => { r.totals.availableQuantity.sum = '9007199254740993.1000001'; }, 'SUM'],
    [valid, r => { r.warehouses[1].identity.sourceAccount = 'other'; }, 'IDENTIFIER'],
    [valid, r => { r.warehouses[1].identity.sku = 'other'; }, 'IDENTIFIER'],
    [valid, r => { r.warehouses[1].rowKey = r.warehouses[0].rowKey; }, 'IDENTIFIER'],
    [valid, r => { r.warehouseCount++; }, 'SHAPE'],
    [valid, r => { r.totals.availableQuantity.reported--; }, 'METRIC'],
    [missing, r => { r.totals.inventoryQuantity.missing++; }, 'METRIC'],
    [valid, r => { r.unit = 'kg'; }, 'UNIT'],
    [mixed, r => { r.unitConflict = false; }, 'UNIT'],
    [missing, r => { r.unit = 'pcs'; }, 'UNIT'],
    [none, r => {
      for (const w of r.warehouses) w.quantities.availableQuantity = w.quantities.inventoryQuantity = null;
      for (const t of Object.values(r.totals)) Object.assign(t, { reported: 0, missing: 2 });
    }, 'EVIDENCE'],
  ]) {
    const bad = structuredClone(source);
    change(bad);
    const result = await run(bad);
    if (result.state !== 'INCOMPLETE' || result.reason !== reason || result.verifiedGroups) return false;
  }
  return (await run(valid, valid)).reason === 'IDENTIFIER';
}

async function negativeChecks(record, raw) {
  const encode = value => Buffer.from(JSON.stringify(value));
  if (record.id === 'order_time') {
    const changed = structuredClone(raw);
    changed.current.total.orders++;
    return (await reconcile(record, encode(changed))).state === 'MISMATCH';
  }
  if (Object.hasOwn(descriptions, record.id) && !(await textChecks(record, raw))) return false;
  if (record.id === 'domestic_inventory_skus') return domesticChecks(record, raw);
  if (record.id !== 'after_sales_reviews') return true;
  const empty = { ...page, count: 0, total: 0, rows: [] };
  const paged = { ...page, count: 26, total: 26,
    rows: Array.from({ length: 25 }, (_, i) => ({ ...raw.rows[0], rowKey: String(i) })) };
  const limited = await reconcile(record, encode(paged));
  if (limited.state !== 'MATCH' || !limited.pageLimited) return false;
  paged.rows[0].content = 'x'.repeat(201);
  const changed = structuredClone(raw);
  changed.rows[0].star = '3';
  const absent = structuredClone(raw);
  delete absent.rows[0].starFinal;
  return (await reconcile({ ...record, path: record.path + '/wrong' }, encode(raw))).state === 'REQUEST_MISMATCH' &&
    (await reconcile({ ...record, body: { ...record.body, page: 2 } }, encode(raw))).state === 'REQUEST_MISMATCH' &&
    (await reconcile(record, encode(empty))).state === 'EMPTY' &&
    (await reconcile(record, encode(paged))).state === 'METRICS_MATCH_TEXT_CLIPPED' &&
    compare({ id: record.id, checked: 0 }, raw, changed) === 'MISMATCH' &&
    compare({ id: record.id, checked: 0 }, absent, raw) === 'MISMATCH';
}

async function main() {
  const [selected, mode] = process.argv.slice(2);
  const test = mode === '--self-test' ? fixtures() : null;
  const expected = selected === 'all' ? Object.keys(inputs) :
    selected === 'ads_campaign_detail' ? ['ads_campaigns', selected] : [selected];
  let campaign, dependency, index = 0;
  for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
    const record = JSON.parse(line);
    const { id, version } = record;
    if (!Object.hasOwn(inputs, id) || id !== expected[index++] ||
        version !== (id === 'sales' || id === 'fba_transit' ? 2 : 1)) throw new Error();
    const bytes = test ? Buffer.from(JSON.stringify(test[id])) :
      record.status ? null : Buffer.from(record.responseBase64, 'base64');
    let summary = await reconcile(record, bytes, campaign);
    if (id === 'ads_campaigns') {
      dependency = summary;
      if (bytes) campaign = firstCampaign(JSON.parse(bytes.toString('utf8')).rows);
      if (selected === 'ads_campaign_detail') continue;
    }
    if (id === 'ads_campaign_detail' && selected === id && record.status &&
        ['READER_ERROR', 'QUERY_ERROR'].includes(dependency.state)) summary.state = dependency.state;
    if (test && !(await negativeChecks(record, test[id]))) summary.state = 'SELF_TEST_FAILED';
    process.stdout.write(JSON.stringify(summary) + '\n');
  }
  if (index !== expected.length) throw new Error();
}

main().catch(() => { process.exitCode = 1; });
