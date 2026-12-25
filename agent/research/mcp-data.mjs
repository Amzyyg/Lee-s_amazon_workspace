import { createHash } from 'node:crypto';
import { parseLengthSpecification } from './metrics.mjs';
import { researchScope } from './mcp-plan.mjs';

const month = value => String(value ?? '').match(/^(\d{4})-?(\d{2})/)?.slice(1).join('-') ?? null;
const day = value => value?.slice(0, 10) ?? null;
const percent = value => value == null ? null : value * 100;
const blank = name => Object.fromEntries(name.map(key =>
  [key, { sources: [], rows: [], windowStart: null, windowEnd: null, observedAt: null }]));

// Each response carries the stepId, tool, actual arguments, broker data and observation time.
// Source locations are local metadata as in build-snapshot.mjs:99–108.
export function mergeRows({ entry, draft, snapshot, responses }) {
  const scope = researchScope(entry, draft, snapshot);
  const category = entry === 'category';
  const market = draft.market;
  const out = {
    schemaVersion: 1, market, currency: scope.reuse ? snapshot.currency : null,
    category: blank(['marketTotals', 'priceBands', 'demand', 'rankedRows', 'variants', 'keywords', 'reviews']),
    product: blank(['marketTotals', 'rankedRows', 'details', 'variants', 'families', 'childOrders', 'keywords', 'reviews']),
    scopeId: scope.id, categoryId: scope.categoryId,
  };
  if (scope.reuse) out[entry] = structuredClone(snapshot[entry]);
  const group = out[entry];
  for (const { stepId, tool, arguments: args, data, observedAt } of responses) {
    if (args.marketplace !== market || (data.marketplace && data.marketplace !== market)
        || (data.market && data.market !== market)) continue;
    if (args.categoryId && out.categoryId && args.categoryId !== out.categoryId) continue;
    if (data.categoryId && args.categoryId && data.categoryId !== args.categoryId) continue;
    out.categoryId ??= args.categoryId ?? null;
    const sourceFile = 'mcp/' + market + '/' + tool + '/' + stepId + '/'
      + createHash('sha256').update(JSON.stringify(args)).digest('hex');
    function put(name, row, sourceRow, keys, start = null, end = null) {
      const set = group[name];
      if (!set.sources.includes(sourceFile)) set.sources.push(sourceFile);
      if (start && (!set.windowStart || start < set.windowStart)) set.windowStart = start;
      if (end && (!set.windowEnd || end > set.windowEnd)) set.windowEnd = end;
      if (observedAt && (!set.observedAt || observedAt > set.observedAt)) set.observedAt = observedAt;
      const value = { ...row, sourceFile, sourceRow, sourceIndex: set.sources.indexOf(sourceFile) };
      const prior = keys.every(key => row[key] != null)
        && set.rows.find(item => keys.every(key => item[key] === row[key]));
      if (prior) Object.assign(prior, value);
      else set.rows.push(value);
    }

    // docs/mcp-catalog.md:5445–5460,5500,5601–5625,5673. Fractions use percentage points.
    if (tool === 'category_report_detail') {
      out.currency ??= data.currency ?? null;
      const monthly = data.dataRange === 'LAST_24_MONTHS';
      const reports = monthly ? data.monthlyList ?? [] : data.dataRange === 'LAST_30_DAYS' ? [data] : [];
      reports.forEach((item, index) => {
        const period = monthly ? month(item.statMonth) : data.dataRange;
        if (!period) return;
        put('marketTotals', {
          period, sampleCount: (monthly ? item.products : item.sampleProducts) ?? null,
          estimatedUnits: item.totalSales ?? null, revenueGbp: item.totalRevenue ?? null,
          brandCount: item.brands ?? null, sellerCount: item.sellers ?? null,
          productCr10: percent(item.top10ProductCrn), brandCr10: percent(item.top10BrandCrn),
          sellerCr10: percent(item.top10SellerCrn),
          ...(category ? { amzLinkCount: item.sellerTypeTrends?.find(t => t.dimension === 'AMZ')?.asins ?? null } : {}),
        }, index, ['period'], data.periodStart, data.periodEnd);
      });
    }

    // docs/mcp-catalog.md:5747–5753. Only a numeric boundary from the bucket is evidence.
    if (tool === 'category_trend') {
      const price = data.metrics?.find(item => item.metric === 'price');
      price?.buckets.forEach((item, index) => {
        const band = /^(\d+(?:\.\d+)?)\s*(?:[-~]\s*(\d+(?:\.\d+)?)|\+)?$/.exec(item.key ?? item.label);
        put('priceBands', { lowerGbp: band ? Number(band[1]) : null,
          upperGbp: band?.[2] ? Number(band[2]) : null, linkCount: item.products ?? null },
        index, ['lowerGbp'], month(data.dataMonth), month(data.dataMonth));
      });
    }

    // docs/mcp-catalog.md:6103–6118. Per-term purchase and offer fields are absent here.
    if (tool === 'category_demand_report') {
      const dates = (data.goodsTrendItems ?? []).map(item => item.date).filter(Boolean).sort();
      data.popularKeywordItems?.forEach((item, index) => put('demand', {
        term: item.keyword ?? null, searches: item.searchVolume ?? null,
        purchases: null, offerCount: null, purchaseRate: null, supplyDemandRatio: null,
      }, index, ['term'], dates[0], dates.at(-1)));
    }

    // docs/mcp-catalog.md:6344–6353,6464–6473,6483–6489. Align series by date.
    if (tool === 'keyword_batch_info') {
      data.items?.forEach((item, index) => {
        if (item.resultStatus === 'no_data') return;
        put('keywords', {
          term: item.keyword ?? null, period: month(data.month), searches: item.searchVolume ?? null,
          purchases: item.purchaseVolume ?? null, purchaseRate: percent(item.purchaseRate),
          offerCount: item.products ?? null, supplyDemandRatio: item.supplyDemandRatio ?? null,
          relevance: null, matchedAsins: null,
        }, index, ['term', 'period'], month(data.month), month(data.month));
      });
    }
    if (tool === 'keyword_trend') {
      const { searchVolume = [], purchaseVolume = [], purchaseRate = [] } = data.series ?? {};
      const dates = new Set([...searchVolume, ...purchaseVolume, ...purchaseRate].map(item => item.date));
      for (const date of dates) {
        const series = [searchVolume, purchaseVolume, purchaseRate].find(list => list.some(p => p.date === date));
        const value = list => list.find(p => p.date === date)?.value ?? null;
        put('keywords', { term: data.keyword ?? null, month: month(date), searches: value(searchVolume),
          purchases: value(purchaseVolume), purchaseRate: percent(value(purchaseRate)) },
        series.findIndex(p => p.date === date), ['term', 'month'], data.dateRange?.startDate, data.dateRange?.endDate);
      }
    }

    // docs/mcp-catalog.md:4119–4136,4150–4152,4165,4180–4182. Rank is page offset plus row order.
    if (tool === 'asin_list') {
      const period = data.dataMode === 'MONTHLY' ? month(data.dataMonth)
        : data.dataMode === 'NEAR_30_DAYS' ? 'near30' : null;
      const cursor = data.page?.cursor ?? args.page?.cursor;
      if (stepId === 'supplement') {
        group.supplementPages = [...new Set([...(group.supplementPages ?? []), cursor])];
      }
      data.items?.forEach((item, index) => {
        if (item.marketplace && item.marketplace !== market) return;
        out.currency ??= item.currency ?? null;
        if (stepId === 'variants') {
          const prior = group.variants.rows.find(row => row.childAsin === item.asin);
          put('variants', { ...prior, parentAsin: item.parent ?? prior?.parentAsin ?? null,
            childAsin: item.asin ?? null, attributes: prior?.attributes ?? null,
            length: prior?.length ?? null, lengthUnit: prior?.lengthUnit ?? null,
            priceGbp: item.price ?? null, purchaseSignalUnits: item.amzUnit ?? null,
            signalObservedOn: day(item.amzUnitDate),
            ...(!category ? { rosterStatus: prior?.rosterStatus ?? null, availableOn: day(item.availableDate) } : {}),
          }, index, ['childAsin']);
          return;
        }
        const supplement = stepId === 'supplement' || stepId === 'asins';
        const existing = group.rankedRows.rows.find(row => row.period === period && row.asin === item.asin);
        if (existing && supplement) return;
        put('rankedRows', {
          period, rank: cursor == null ? null : cursor + index + 1, asin: item.asin ?? null,
          parentAsin: item.parent ?? null, title: item.title ?? null, type: null, typeEvidence: null,
          brand: item.brand ?? null, seller: item.sellerName ?? null, priceGbp: item.price ?? null,
          estimatedMonthlyUnits: item.monthlySales ?? null, revenueGbp: item.monthlyRevenue ?? null,
          listedOn: day(item.availableDate), detailListedOn: existing?.detailListedOn ?? null,
          rating: item.rating ?? null, ratingCount: item.reviewCount ?? null, writtenReviewCount: null,
          isAmz: existing?.isAmz ?? null, detailFetched: existing?.detailFetched ?? false, supplement,
          ...(!category ? { matchClass: null, matchEvidence: null, includesNozzle: null } : {}),
        }, index, ['period', 'asin']);
      });
    }

    // docs/mcp-catalog.md:3914–3921,3925–3936. A roster supplies attributes, never order totals.
    if (tool === 'asin_detail') {
      data.items?.forEach((item, index) => {
        if (item.resultStatus === 'no_data' || (item.marketplace && item.marketplace !== market)) return;
        out.currency ??= item.currency ?? null;
        const detailListedOn = day(item.availableDate);
        const ranked = group.rankedRows.rows.find(row => row.period === 'near30' && row.asin === item.asin);
        if (ranked) {
          ranked.detailListedOn = detailListedOn;
          ranked.detailFetched = true;
          ranked.detailSource = { sourceFile, sourceRow: index };
          ranked.parentAsin ??= item.parentAsin ?? null;
          ranked.seller ??= item.seller?.name ?? null;
          ranked.isAmz = ['FBA', 'FBM', 'AMZ'].includes(item.seller?.type) ? item.seller.type === 'AMZ' : null;
        }
        const roster = item.variationList;
        if (!category) put('details', {
          asin: item.asin ?? null, parentAsin: item.parentAsin ?? null, detailListedOn, priceGbp: item.price ?? null,
          declaredChildAsins: roster?.map(child => child.asin ?? null) ?? null,
          attributes: roster?.map(child => ({ asin: child.asin ?? null, attribute: child.attribute ?? null })) ?? null,
        }, index, ['asin']);
        roster?.forEach(child => {
          const prior = group.variants.rows.find(row => row.childAsin === child.asin);
          const size = parseLengthSpecification(child.attribute?.replace(/^size:\s*/i, ''));
          put('variants', {
            parentAsin: item.parentAsin ?? ranked?.parentAsin ?? null, childAsin: child.asin ?? null,
            attributes: child.attribute ?? null, length: size?.unit ? size.length : null, lengthUnit: size?.unit ?? null,
            priceGbp: prior?.priceGbp ?? null, purchaseSignalUnits: prior?.purchaseSignalUnits ?? null,
            signalObservedOn: prior?.signalObservedOn ?? null,
            ...(!category ? { rosterStatus: 'declared', availableOn: prior?.availableOn ?? null } : {}),
          }, index, ['childAsin']);
        });
      });
    }

    // docs/mcp-catalog.md:7619–7628,7635–7639. The sampled ASIN does not identify a review's child.
    if (tool === 'asin_review_list') {
      data.reviews?.forEach((review, index) => {
        const excerpt = [review.title, review.content].filter(Boolean).join(' — ')
          .replace(/[\w.+-]+@[\w.-]+\.[\w.-]+|https?:\/\/\S+|www\.\S+|\+?\d[\d\s()-]{8,}\d/gi, '[redacted]')
          .replace(/\s+/g, ' ').trim().slice(0, 240);
        put('reviews', {
          reviewId: review.reviewId ?? null, sampledAsin: data.asin ?? null, childAsin: null,
          stars: review.star ?? null, reviewedOn: day(review.date), attributes: review.skus?.join(' | ') || null,
          evidenceExcerpt: excerpt || null,
        }, index, ['reviewId'], data.coverageStartDate, data.coverageEndDate);
      });
    }
  }
  if (!category) {
    // docs/mcp-catalog.md:4122–4124,4150–4151,3934–3936. Retain the first ranked link per family.
    const parents = new Set(group.families.rows.map(row => row.parentAsin));
    for (const row of group.rankedRows.rows.toSorted((a, b) => a.rank - b.rank)) {
      if (row.period !== 'near30' || !row.asin || !row.parentAsin || parents.has(row.parentAsin)
          || row.matchClass === 'excluded') continue;
      parents.add(row.parentAsin);
      if (!group.families.sources.includes(row.sourceFile)) group.families.sources.push(row.sourceFile);
      group.families.rows.push({ parentAsin: row.parentAsin, brand: row.brand, repAsin: row.asin,
        sourceFile: row.sourceFile, sourceIndex: group.families.sources.indexOf(row.sourceFile), sourceRow: row.sourceRow });
    }
    for (const family of group.families.rows) {
      const rep = group.variants.rows.find(row => row.childAsin === family.repAsin);
      family.rosterStatus ??= rep?.rosterStatus ?? null;
      family.repLength ??= rep?.length ?? null;
      family.repLengthUnit ??= rep?.lengthUnit ?? null;
    }
  }
  return out;
}
