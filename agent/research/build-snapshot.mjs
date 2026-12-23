import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const OUT_PATH = join(SCRIPT_DIR, 'uk-snapshot.json');
const MAX_BYTES = 3 * 1024 * 1024;

const C = 'tmp/英国园艺水管类目-20261223';
const P = 'tmp/英国伸缩水管-20261222';
const CATEGORY_ID = '11052671_4224744031_4224928031_4224940031_4224943031';

const argv = process.argv.slice(2);
const sourceIndex = argv.indexOf('--source');
const sourceArg = sourceIndex >= 0 ? argv[sourceIndex + 1] : undefined;
const checkMode = argv.includes('--check');

function fail(message) {
  console.error(`build-snapshot: ${message}`);
  process.exit(1);
}

if (!sourceArg) fail('--source <main checkout> is required');
const SOURCE_ROOT = resolve(sourceArg);

function abs(rel) {
  return join(SOURCE_ROOT, ...rel.split('/'));
}

function load(rel) {
  const file = abs(rel);
  if (!existsSync(file)) throw new Error(`Missing input: ${rel}`);
  return JSON.parse(readFileSync(file, 'utf8'));
}

function num(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = String(v).trim();
  if (s === '') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

// These fields are vendor fractions. Store percentage points for percent displays.
function percentagePoints(value) {
  const fraction = num(value);
  return fraction === null ? null : fraction * 100;
}

function monthOf(v) {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  if (/^\d{6}$/.test(s)) return `${s.slice(0, 4)}-${s.slice(4, 6)}`;
  if (/^\d{4}-\d{2}/.test(s)) return s.slice(0, 7);
  return null;
}

function dateOnly(v) {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  if (s === '') return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

function latestTs(items) {
  let max = null;
  for (const item of items) {
    const raw = item?.completed_utc ?? item?.called_utc;
    if (!raw) continue;
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) continue;
    const iso = d.toISOString();
    if (max === null || iso > max) max = iso;
  }
  return max;
}

function minMax(values) {
  let min = null;
  let max = null;
  for (const v of values) {
    if (v === null || v === undefined) continue;
    if (min === null || v < min) min = v;
    if (max === null || v > max) max = v;
  }
  return { min, max };
}

function parseSize(value) {
  if (value === null || value === undefined) return { length: null, lengthUnit: null };
  const m = String(value).trim().match(/^(\d+(?:\.\d+)?)\s*([A-Za-z]+)$/);
  if (!m) return { length: null, lengthUnit: null };
  return { length: Number(m[1]), lengthUnit: m[2] };
}

function makeSet(sources, windowStart, windowEnd, observedAt, rows) {
  const index = new Map(sources.map((source, i) => [source, i]));
  const outRows = rows.map((row) => {
    const { sourceFile, ...rest } = row;
    const sourceIndex = index.get(sourceFile);
    if (sourceIndex === undefined) throw new Error(`Row source missing from sources: ${sourceFile}`);
    return { ...rest, sourceIndex };
  });
  return { sources, windowStart, windowEnd, observedAt, rows: outRows };
}

function sanitizeExcerpt(title, content) {
  let s = [title, content]
    .filter((v) => typeof v === 'string' && v.trim() !== '')
    .join(' — ');
  s = s
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[redacted]')
    .replace(/https?:\/\/\S+|www\.\S+/gi, '[redacted]')
    .replace(/\+?\d[\d\s()-]{8,}\d/g, '[redacted]')
    .replace(/\s+/g, ' ')
    .trim();
  if (s.length > 240) s = s.slice(0, 240);
  return s === '' ? null : s;
}

function monthlyMarketRows(rel, report, withAmz = false) {
  const list = report?.data?.monthlyList ?? [];
  return list.map((m, i) => {
    const row = {
      period: monthOf(m.statMonth),
      sampleCount: num(m.products),
      estimatedUnits: num(m.totalSales),
      revenueGbp: num(m.totalRevenue),
      brandCount: num(m.brands),
      sellerCount: num(m.sellers),
      productCr10: percentagePoints(m.top10ProductCrn),
      brandCr10: percentagePoints(m.top10BrandCrn),
      sellerCr10: percentagePoints(m.top10SellerCrn),
    };
    if (withAmz) {
      const amz = (m.sellerTypeTrends ?? []).find((t) => t.dimension === 'AMZ');
      row.amzLinkCount = amz ? num(amz.asins) : null;
    }
    row.sourceFile = rel;
    row.sourceRow = i;
    return row;
  });
}

function snapshotMarketRow(rel, report, withAmz = false) {
  const d = report?.data ?? {};
  const row = {
    period: d.dataRange ?? null,
    sampleCount: num(d.sampleProducts),
    estimatedUnits: num(d.totalSales),
    revenueGbp: num(d.totalRevenue),
    brandCount: num(d.brands),
    sellerCount: num(d.sellers),
    productCr10: null,
    brandCr10: null,
    sellerCr10: null,
  };
  if (withAmz) row.amzLinkCount = null;
  row.sourceFile = rel;
  row.sourceRow = 0;
  return [row];
}

function parseBand(key) {
  const s = String(key ?? '').trim();
  const m = s.match(/^(\d+(?:\.\d+)?)\s*[-~]\s*(\d+(?:\.\d+)?)$/);
  if (m) return { lowerGbp: Number(m[1]), upperGbp: Number(m[2]) };
  const low = s.match(/^(\d+(?:\.\d+)?)/);
  if (low) return { lowerGbp: Number(low[1]), upperGbp: null };
  return { lowerGbp: null, upperGbp: null };
}

function priceBandRows(rel, report) {
  const buckets = report?.data?.metrics?.[0]?.buckets ?? [];
  return buckets.map((b, i) => {
    const { lowerGbp, upperGbp } = parseBand(b.key ?? b.label);
    return { lowerGbp, upperGbp, linkCount: num(b.products), sourceFile: rel, sourceRow: i };
  });
}

function categoryDemandRows(rel, report) {
  const items = report?.data?.popularKeywordItems ?? [];
  return items.map((it, i) => ({
    term: it.keyword ?? null,
    searches: num(it.searchVolume),
    purchases: null,
    offerCount: null,
    purchaseRate: null,
    supplyDemandRatio: null,
    sourceFile: rel,
    sourceRow: i,
  }));
}

function amzFlagOf(seller) {
  if (seller === 'Amazon') return true;
  if (seller === null || seller === 'Amazon US' || seller === 'Amazon EU') return null;
  return false;
}

function categoryRankedRows(rel, list, detailMap) {
  let nearKept = 0;
  let nearMatched = 0;
  let nearDated = 0;
  const rows = list.map((r, i) => {
    const seller = r.seller === '' ? null : (r.seller ?? null);
    let detailListedOn = null;
    if (r.period === 'near30' && r.keep === true) {
      nearKept += 1;
      const det = r.asin != null ? detailMap.get(r.asin) : undefined;
      if (det) {
        nearMatched += 1;
        detailListedOn = dateOnly(det.availableDate);
        if (detailListedOn !== null) nearDated += 1;
      }
    }
    return {
      period: r.period === 'near30' ? 'near30' : monthOf(r.period),
      rank: r.rank ?? null,
      asin: r.asin ?? null,
      parentAsin: r.parent ?? null,
      title: r.title ?? null,
      type: r.type ?? null,
      typeEvidence: r.evidence ?? null,
      brand: r.brand === '' ? null : (r.brand ?? null),
      seller,
      priceGbp: num(r.price),
      estimatedMonthlyUnits: num(r.sales),
      revenueGbp: num(r.revenue),
      listedOn: dateOnly(r.date),
      detailListedOn,
      rating: num(r.rating),
      ratingCount: num(r.reviews),
      writtenReviewCount: null,
      isAmz: amzFlagOf(seller),
      sourceFile: rel,
      sourceRow: i,
    };
  });
  if (nearKept !== 189 || nearMatched !== 189 || nearDated !== 165) {
    throw new Error(`Category near30 detail count mismatch: kept=${nearKept} matched=${nearMatched} dated=${nearDated}`);
  }
  return rows;
}

function categoryVariantRows(rel, list) {
  return list.map((r, i) => {
    const { length, lengthUnit } = parseSize(r.size);
    return {
      parentAsin: r.parent ?? null,
      childAsin: r.child ?? null,
      attributes: r.attr ?? null,
      length,
      lengthUnit,
      priceGbp: num(r.price),
      purchaseSignalUnits: num(r.amzUnit),
      signalObservedOn: dateOnly(r.amzUnitDate),
      sourceFile: rel,
      sourceRow: i,
    };
  });
}

function categoryKeywordRows(rel, report) {
  const d = report?.data ?? {};
  const term = d.keyword ?? report?.arguments?.keyword ?? null;
  const series = d.series ?? {};
  const volume = series.searchVolume ?? [];
  const purchases = new Map((series.purchaseVolume ?? []).map((x) => [x.date, x.value]));
  const rates = new Map((series.purchaseRate ?? []).map((x) => [x.date, x.value]));
  return volume.map((x, i) => ({
    term,
    month: x.date ?? null,
    searches: num(x.value),
    purchases: num(purchases.get(x.date)),
    purchaseRate: percentagePoints(rates.get(x.date)),
    sourceFile: rel,
    sourceRow: i,
  }));
}

function reviewRows(rel, file) {
  const reviews = file?.data?.reviews ?? [];
  const sampledAsin = file?.arguments?.asin ?? null;
  return reviews.map((rv, i) => ({
    sampledAsin,
    childAsin: rv.asin ?? null,
    stars: num(rv.star),
    reviewedOn: dateOnly(rv.date),
    attributes: Array.isArray(rv.skus) && rv.skus.length ? rv.skus.join(' | ') : null,
    evidenceExcerpt: sanitizeExcerpt(rv.title, rv.content),
    sourceFile: rel,
    sourceRow: i,
  }));
}

function productRankedRows(rel, file, detailMap, famParents, famRel) {
  const items = file?.data?.items ?? [];
  const mode = file?.data?.dataMode;
  const period = mode === 'MONTHLY' ? monthOf(file?.data?.dataMonth)
    : mode === 'NEAR_30_DAYS' ? 'near30'
      : (file?.data?.dataMonth ? monthOf(file.data.dataMonth) : null);
  return items.map((it, i) => {
    const det = it.asin != null ? detailMap.get(it.asin) : undefined;
    const isCurrent = period === 'near30';
    return {
      period,
      rank: i + 1,
      asin: it.asin ?? null,
      parentAsin: it.parent ?? null,
      title: it.title ?? null,
      type: null,
      typeEvidence: null,
      brand: it.brand ?? null,
      seller: it.seller ?? null,
      priceGbp: num(it.price),
      estimatedMonthlyUnits: num(it.monthlySales),
      revenueGbp: num(it.monthlyRevenue),
      listedOn: dateOnly(it.availableDate),
      detailListedOn: det ? dateOnly(det.availableDate) : null,
      rating: num(it.rating),
      ratingCount: num(it.reviewCount),
      writtenReviewCount: null,
      isAmz: null,
      matchClass: isCurrent ? (famParents.has(it.parent) ? 'qualified' : 'excluded') : null,
      matchEvidence: isCurrent ? famRel : null,
      includesNozzle: null,
      sourceFile: rel,
      sourceRow: i,
    };
  });
}

function productDetailRows(rel, file) {
  const items = file?.data?.items ?? [];
  return items.map((it, i) => {
    const vl = Array.isArray(it.variationList) ? it.variationList : null;
    return {
      asin: it.asin ?? null,
      parentAsin: it.parentAsin ?? null,
      detailListedOn: dateOnly(it.availableDate),
      priceGbp: num(it.price),
      declaredChildAsins: vl ? vl.map((v) => v.asin ?? null) : null,
      attributes: vl ? vl.map((v) => ({ asin: v.asin ?? null, attribute: v.attribute ?? null })) : null,
      sourceFile: rel,
      sourceRow: i,
    };
  });
}

function rosterStatusOf(flags) {
  const f = flags ?? [];
  if (f.includes('declared_roster_child')) return 'declared';
  if (f.includes('unmapped_extra_not_in_variationList')) return 'extra';
  if (f.includes('missing_roster') || f.includes('unknown_roster') || f.includes('placeholder')) return 'unknown';
  return null;
}

function productVariantRows(rel, list) {
  return list.map((r, i) => {
    const { length, lengthUnit } = parseSize(r.nominalLength);
    return {
      parentAsin: r.parent ?? null,
      childAsin: r.child ?? null,
      attributes: r.attr ?? null,
      length,
      lengthUnit,
      priceGbp: num(r.currentListPriceGBP),
      purchaseSignalUnits: num(r.amzUnit),
      signalObservedOn: dateOnly(r.amzUnitDate),
      rosterStatus: rosterStatusOf(r.flags),
      availableOn: dateOnly(r.availableDate),
      sourceFile: rel,
      sourceRow: i,
    };
  });
}

function productFamilyRows(famRel, fam, vmByChild) {
  return fam.map((f, i) => {
    const rep = f.repASIN != null ? vmByChild.get(f.repASIN) : undefined;
    const { length, lengthUnit } = parseSize(rep ? rep.nominalLength : null);
    return {
      parentAsin: f.parent ?? null,
      brand: f.brand ?? null,
      repAsin: f.repASIN ?? null,
      rosterStatus: f.rosterStatus ?? null,
      repLength: length,
      repLengthUnit: lengthUnit,
      sourceFile: famRel,
      sourceRow: i,
    };
  });
}

function productChildOrderRows(vmRel, vm, orderFiles) {
  const orders = new Map();
  for (const { rel, json } of orderFiles) {
    const entities = json?.data?.data?.entities ?? [];
    entities.forEach((e, i) => {
      if (e.asin == null) return;
      if (orders.has(e.asin)) throw new Error(`Ambiguous order entity join: ${e.asin}`);
      orders.set(e.asin, { orders: e.orders, rel, row: i });
    });
  }
  return vm.map((r, i) => {
    const child = r.child ?? null;
    const ord = child != null ? orders.get(child) : undefined;
    let reportedOrders = null;
    let observationStatus = 'unobserved';
    let sourceFile = vmRel;
    let sourceRow = i;
    if (ord) {
      reportedOrders = num(ord.orders);
      observationStatus = reportedOrders === null ? 'unobserved' : reportedOrders > 0 ? 'positive' : 'explicitZero';
      sourceFile = ord.rel;
      sourceRow = ord.row;
    }
    return {
      parentAsin: r.parent ?? null,
      childAsin: child,
      reportedOrders,
      observationStatus,
      sourceFile,
      sourceRow,
    };
  });
}

function productKeywordRowsBatch(rel, file) {
  const d = file?.data ?? {};
  const period = monthOf(d.month ?? file?.arguments?.month);
  return (d.items ?? []).map((it, i) => ({
    term: it.keyword ?? null,
    period,
    searches: num(it.searchVolume),
    purchases: num(it.purchaseVolume),
    offerCount: num(it.products),
    purchaseRate: percentagePoints(it.purchaseRate),
    supplyDemandRatio: num(it.supplyDemandRatio),
    relevance: null,
    matchedAsins: null,
    sourceFile: rel,
    sourceRow: i,
  }));
}

function xydcKeywordList(file) {
  const text = file?.raw_envelope?.result?.content?.[0]?.text;
  if (typeof text === 'string') {
    const parsed = JSON.parse(text);
    const list = parsed?.data?.list;
    if (Array.isArray(list)) return list;
  }
  const list = file?.data?.data?.list;
  return Array.isArray(list) ? list : [];
}

function productKeywordRowsXydc(rel, file) {
  const list = xydcKeywordList(file);
  const reportDates = list
    .map((it) => it.abaReport)
    .find((aba) => aba && aba.reportFromDate && aba.reportToDate);
  const fallbackPeriod = reportDates ? `${reportDates.reportFromDate}/${reportDates.reportToDate}` : null;
  return list.map((it, i) => {
    const aba = it.abaReport ?? null;
    const period = aba && aba.reportFromDate && aba.reportToDate
      ? `${aba.reportFromDate}/${aba.reportToDate}` : fallbackPeriod;
    return {
      term: it.searchTerm ?? null,
      period,
      searches: aba ? num(aba.weeklySearchVolume) : null,
      purchases: null,
      offerCount: null,
      purchaseRate: null,
      supplyDemandRatio: null,
      relevance: null,
      matchedAsins: null,
      sourceFile: rel,
      sourceRow: i,
    };
  });
}

function productKeywordRowsCompare(rel, file) {
  const period = dateOnly(file?.called_utc ?? file?.completed_utc);
  return (file?.data?.data?.list ?? []).map((it, i) => ({
    term: it.searchTerm ?? null,
    period,
    searches: null,
    purchases: null,
    offerCount: null,
    purchaseRate: null,
    supplyDemandRatio: null,
    relevance: num(it.correlation?.score),
    matchedAsins: Array.isArray(it.asins) ? it.asins.map((a) => a.asin ?? null) : null,
    sourceFile: rel,
    sourceRow: i,
  }));
}

const C_KEYWORD_RELS = ['garden_hose', 'hose_pipe', 'expandable_garden_hose', 'hose_reel', 'garden_hose_30m']
  .map((name) => `${C}/cache/supplement-keyword_trend-UK-${name}.json`);
const C_REVIEW_RELS = ['B0001IWLM6', 'B0056GUJ1I', 'B09MQ46LGJ', 'B0BNLMGVS9', 'B0C7THGP1L', 'B0CTKMPSYR', 'B0FB8H5TYD', 'B0GCMBC1KB']
  .map((asin) => `${C}/cache/supplement-asin_review_list-UK-${asin}-allstar-p1-s20-DATE-DESC-completion1.json`);
const P_REVIEW_RELS = [
  `${P}/cache/asin_review_list-UK-B0DZR7VRHL-live-p1-s40-star123-DATE-DESC.json`,
  `${P}/cache/asin_review_list-UK-B084M2W4C5-live-p1-s40-star123-DATE-DESC-completion1.json`,
  `${P}/cache/asin_review_list-UK-B08SWRS8JK-live-p1-s40-star123-DATE-DESC-completion1.json`,
  `${P}/cache/asin_review_list-UK-B0HBPNMJTF-live-p1-s40-star123-DATE-DESC-completion1.json`,
];
const P_DETAIL_RELS = [
  `${P}/cache/asin_detail-UK-group1-1_20.json`,
  `${P}/cache/asin_detail-UK-group2-21_40.json`,
  `${P}/cache/asin_detail-UK-group3-41_59.json`,
  `${P}/cache/asin_detail-UK-july-group1-1_20.json`,
  `${P}/cache/asin_detail-UK-july-group2-21_40.json`,
  `${P}/cache/asin_detail-UK-july-group3-41_55.json`,
];
const C_DETAIL_RELS = ['batch1-1_20', 'batch2-21_40', 'batch3-41_60', 'batch4-61_80', 'batch5-81_100', 'batch6-101_120', 'batch7-121_133']
  .map((name) => `${C}/cache/asin_detail-UK-current200-${name}.json`);

function buildReviewSet(rels) {
  const files = rels.map((rel) => ({ rel, json: load(rel) }));
  const rows = files.flatMap((f) => reviewRows(f.rel, f.json));
  const { min, max } = minMax(rows.map((r) => r.reviewedOn));
  return makeSet(files.map((f) => f.rel), min, max, latestTs(files.map((f) => f.json)), rows);
}

function buildCategory() {
  const c24Rel = `${C}/cache/category_report_detail-UK-full-LAST_24_MONTHS-s200.json`;
  const c30Rel = `${C}/cache/category_report_detail-UK-full-LAST_30_DAYS-s200.json`;
  const c24 = load(c24Rel);
  const c30 = load(c30Rel);
  const marketTotals = makeSet(
    [c24Rel, c30Rel],
    minMax([c24.data?.periodStart, c30.data?.periodStart]).min,
    minMax([c24.data?.periodEnd, c30.data?.periodEnd]).max,
    latestTs([c24, c30]),
    [...monthlyMarketRows(c24Rel, c24, true), ...snapshotMarketRow(c30Rel, c30, true)],
  );

  const trendRel = `${C}/cache/category_trend-UK-full-price-topN200.json`;
  const trend = load(trendRel);
  const priceBands = makeSet(
    [trendRel],
    trend.data?.periodStart ?? null,
    trend.data?.periodEnd ?? null,
    latestTs([trend]),
    priceBandRows(trendRel, trend),
  );

  const demandRel = `${P}/cache/category_demand_report-UK-${CATEGORY_ID}-days365.json`;
  const demand = load(demandRel);
  const demandDates = minMax((demand.data?.goodsTrendItems ?? []).map((x) => dateOnly(x.date)));
  const demandSet = makeSet(
    [demandRel],
    demandDates.min,
    demandDates.max,
    latestTs([demand]),
    categoryDemandRows(demandRel, demand),
  );

  const listRel = `${C}/analysis/list-rows.json`;
  const detailFiles = [...C_DETAIL_RELS, ...P_DETAIL_RELS].map((rel) => ({ rel, json: load(rel) }));
  const detailMap = new Map();
  for (const f of detailFiles) {
    for (const it of f.json?.data?.items ?? []) {
      if (it.asin == null) continue;
      if (detailMap.has(it.asin)) throw new Error(`Ambiguous detail join: ${it.asin}`);
      detailMap.set(it.asin, it);
    }
  }
  const rankedRows = makeSet(
    [listRel, ...C_DETAIL_RELS, ...P_DETAIL_RELS],
    null,
    null,
    latestTs(detailFiles.map((f) => f.json)),
    categoryRankedRows(listRel, load(listRel), detailMap),
  );
  const variantRel = `${C}/analysis/variant-rows.json`;
  const variants = makeSet([variantRel], null, null, null, categoryVariantRows(variantRel, load(variantRel)));

  const kwFiles = C_KEYWORD_RELS.map((rel) => ({ rel, json: load(rel) }));
  const kwDates = minMax(kwFiles.flatMap((f) => [
    f.json.data?.dateRange?.startDate ?? null,
    f.json.data?.dateRange?.endDate ?? null,
  ]));
  const keywords = makeSet(
    kwFiles.map((f) => f.rel),
    kwDates.min,
    kwDates.max,
    latestTs(kwFiles.map((f) => f.json)),
    kwFiles.flatMap((f) => categoryKeywordRows(f.rel, f.json)),
  );

  const reviews = buildReviewSet(C_REVIEW_RELS);

  return { marketTotals, priceBands, demand: demandSet, rankedRows, variants, keywords, reviews };
}

function buildProduct() {
  const p24Rel = `${P}/cache/category_report_detail-UK-${CATEGORY_ID}-LAST_24_MONTHS-s100.json`;
  const p30Rel = `${P}/cache/category_report_detail-UK-${CATEGORY_ID}-LAST_30_DAYS-s100.json`;
  const p24 = load(p24Rel);
  const p30 = load(p30Rel);
  const marketTotals = makeSet(
    [p24Rel, p30Rel],
    minMax([p24.data?.periodStart, p30.data?.periodStart]).min,
    minMax([p24.data?.periodEnd, p30.data?.periodEnd]).max,
    latestTs([p24, p30]),
    [...monthlyMarketRows(p24Rel, p24), ...snapshotMarketRow(p30Rel, p30)],
  );

  const detailFiles = P_DETAIL_RELS.map((rel) => ({ rel, json: load(rel) }));
  const detailMap = new Map();
  for (const f of detailFiles) {
    for (const it of f.json?.data?.items ?? []) {
      if (it.asin == null) continue;
      if (detailMap.has(it.asin)) throw new Error(`Ambiguous detail join: ${it.asin}`);
      detailMap.set(it.asin, it);
    }
  }

  const vmRel = `${P}/cache/ukv2-variant-map.json`;
  const vm = load(vmRel);
  const vmByChild = new Map();
  for (const r of vm) {
    if (r.child == null) continue;
    if (vmByChild.has(r.child)) throw new Error(`Ambiguous variant-map child: ${r.child}`);
    vmByChild.set(r.child, r);
  }

  const famRel = `${P}/cache/ukv2-fam-rollup.json`;
  const fam = load(famRel);
  if (!Array.isArray(fam) || fam.length !== 47) throw new Error(`Unexpected families row count: ${Array.isArray(fam) ? fam.length : 'not array'}`);
  const famParents = new Set(fam.map((f) => f.parent).filter((p) => p != null));

  const rankCurRel = `${P}/cache/asin_list-UK-node4224943031-total_units-desc-page0-size100-bsv-true.json`;
  const rankJulRel = `${P}/cache/asin_list-UK-node4224943031-total_units-desc-page0-size100-bsv-true-dataMonth202607.json`;
  const rankCur = load(rankCurRel);
  const rankJul = load(rankJulRel);
  const rankedRows = makeSet(
    [rankCurRel, rankJulRel, ...P_DETAIL_RELS],
    null,
    null,
    latestTs([rankCur, rankJul]),
    [
      ...productRankedRows(rankCurRel, rankCur, detailMap, famParents, famRel),
      ...productRankedRows(rankJulRel, rankJul, detailMap, famParents, famRel),
    ],
  );

  const details = makeSet(
    P_DETAIL_RELS,
    null,
    null,
    latestTs(detailFiles.map((f) => f.json)),
    detailFiles.flatMap((f) => productDetailRows(f.rel, f.json)),
  );

  const variants = makeSet([vmRel], null, null, null, productVariantRows(vmRel, vm));

  const families = makeSet([famRel, vmRel], null, null, null, productFamilyRows(famRel, fam, vmByChild));

  const ord1Rel = `${P}/xydc/get_asin_orders_last_30_days-UK-196-batch1-100.json`;
  const ord2Rel = `${P}/xydc/get_asin_orders_last_30_days-UK-196-batch2-96.json`;
  const ord1 = load(ord1Rel);
  const ord2 = load(ord2Rel);
  const childOrders = makeSet(
    [vmRel, ord1Rel, ord2Rel],
    null,
    null,
    latestTs([ord1, ord2]),
    productChildOrderRows(vmRel, vm, [{ rel: ord1Rel, json: ord1 }, { rel: ord2Rel, json: ord2 }]),
  );

  const v2CurRel = `${P}/cache/v2-keyword-batch-info.json`;
  const v2JulRel = `${P}/cache/v2-keyword-batch-info-202607.json`;
  const xyGardenRel = `${P}/xydc/get_keyword_info-UK-garden-hoses-12.json`;
  const xySizedRel = `${P}/xydc/get_keyword_info-UK-sized-variants-20.json`;
  const compareRel = `${P}/xydc/get_multi_asin_keyword_comparison-UK-6asins-p1-s20.json`;
  const kwFiles = [v2CurRel, v2JulRel, xyGardenRel, xySizedRel, compareRel].map((rel) => ({ rel, json: load(rel) }));
  const kwRows = [
    ...productKeywordRowsBatch(v2CurRel, kwFiles[0].json),
    ...productKeywordRowsBatch(v2JulRel, kwFiles[1].json),
    ...productKeywordRowsXydc(xyGardenRel, kwFiles[2].json),
    ...productKeywordRowsXydc(xySizedRel, kwFiles[3].json),
    ...productKeywordRowsCompare(compareRel, kwFiles[4].json),
  ];
  const keywords = makeSet(
    kwFiles.map((f) => f.rel),
    null,
    null,
    latestTs(kwFiles.map((f) => f.json)),
    kwRows,
  );

  const reviews = buildReviewSet(P_REVIEW_RELS);

  return { marketTotals, rankedRows, details, variants, families, childOrders, keywords, reviews };
}

function main() {
  const snapshot = {
    schemaVersion: 1,
    market: 'UK',
    currency: 'GBP',
    category: buildCategory(),
    product: buildProduct(),
  };
  const json = `${JSON.stringify(snapshot)}\n`;
  const bytes = Buffer.byteLength(json, 'utf8');
  if (bytes > MAX_BYTES) throw new Error(`Output exceeds 3 MiB: ${bytes} bytes`);
  if (checkMode) {
    if (!existsSync(OUT_PATH)) fail('uk-snapshot.json is missing');
    const tracked = readFileSync(OUT_PATH);
    if (!tracked.equals(Buffer.from(json, 'utf8'))) fail('uk-snapshot.json is out of date');
    console.log(`check passed (${bytes} bytes)`);
    return;
  }
  writeFileSync(OUT_PATH, json, 'utf8');
  console.log(`wrote uk-snapshot.json (${bytes} bytes)`);
}

try {
  main();
} catch (err) {
  fail(err.message);
}
