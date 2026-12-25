import { createHash } from 'node:crypto';
import { latestCompleteMonth, monthsEndingAt } from './metrics.mjs';

const providerId = 'sellersprite';
const unique = values => [...new Set(values.filter(Boolean))];
const batches = (values, size) => Array.from({ length: Math.ceil(values.length / size) },
  (_, index) => values.slice(index * size, (index + 1) * size));

export function researchScope(entry, draft, snapshot) {
  const category = entry === 'category';
  const node = draft.node?.id.replaceAll('_', ':');
  const cached = snapshot.category.demand.sources.map(source =>
    /category_demand_report-[A-Z]{2}-([\d_]+)-/.exec(source)?.[1]?.replaceAll('_', ':')).find(Boolean);
  const product = draft.object || draft.keywords?.join(' ') || draft.asins?.join(' ');
  const sameMarket = snapshot.market === draft.market;
  const matches = category ? node && (node === cached || node === cached?.split(':').at(-1))
    : (!node || node === cached || node === cached?.split(':').at(-1)) && (
      /伸缩.*(?:水管|软管)|expand(?:able|ing).*\bhose\b/i.test(product)
      || snapshot.product.variants.rows.some(row => row.childAsin && row.childAsin === product));
  const id = JSON.stringify([entry, draft.market, node, category ? null : product, draft.keywords, draft.asins]);
  const reuse = sameMarket && (snapshot.scopeId ? snapshot.scopeId === id : Boolean(matches));
  const categoryId = node?.includes(':') ? node : reuse ? snapshot.categoryId ?? cached : null;
  return { id, reuse, categoryId, keyword: category ? draft.object || draft.node?.path : draft.keywords?.[0] || product };
}

export function planCalls({ entry, draft, snapshot, services, revision, search }) {
  const category = entry === 'category';
  const scope = researchScope(entry, draft, snapshot);
  const group = scope.reuse ? snapshot[entry] : null;
  const rows = name => group?.[name]?.rows ?? [];
  const market = draft.market;
  const tier = ['basic', 'standard', 'advanced'].indexOf(draft.depth ?? 'basic');
  const top = category ? draft.topN ?? 200 : [100, 200, 200][tier];
  const months = category ? draft.months ?? 24 : 24;
  const service = services.find(item => item.providerId === providerId);
  const steps = [];
  const gaps = [];
  const choices = [];
  let categoryId = scope.categoryId;
  let plannedCalls = 0;
  function gap(evidenceSet, reason, requested = 1, available = 0) {
    const labels = {
      childOrders: '子体订单量', keywordEnrichment: '关键词补充数据', node: '类目定位',
      overview: '近期类目汇总', marketTotals: '完整月类目汇总', priceBands: '价格带分布',
      demand: '需求词快照', currentRanks: '当期商品榜单', supplement: '跨类目补样',
      historicalRanks: '历史商品榜单', asins: '指定参考商品', details: '商品详情',
      variants: '变体购买信号', reviews: '评论样本', keywords: '关键词趋势',
    };
    gaps.push({ evidenceSet, label: labels[evidenceSet], requested, available, reason });
  }
  function add(stepId, tool, calls, params, options = {}) {
    if (!calls) return;
    if (!service?.enabled || !service.agents.includes(entry) || !service.tools.includes(tool)
        || !['active', 'verified'].includes(service.keyState)) {
      gap(stepId, '服务、密钥或取数权限不可用。', calls);
      return;
    }
    if (plannedCalls + calls > service.maxBillableCalls) {
      gap(stepId, '还需调用 ' + calls + ' 次，超出本次剩余额度。', calls);
      return;
    }
    steps.push({ stepId, providerId, tool, calls, policyRevision: service.revision,
      entry, scopeId: scope.id, reuse: scope.reuse, params: { marketplace: market, ...params }, ...options });
    plannedCalls += calls;
  }
  function quote() {
    const planId = createHash('sha256').update(JSON.stringify([scope.id, draft, revision, steps])).digest('hex');
    return { planId, revision, categoryId, choices, steps, plannedCalls, gaps,
      services: steps.length ? [{ providerId, policyRevision: service.revision,
        steps: steps.map(({ tool, calls }) => ({ tool, calls })), plannedCalls,
        maxBillableCalls: service.maxBillableCalls, unit: 'request', estimatedUnits: plannedCalls }] : [] };
  }
  if (!category) {
    gap('childOrders', '订单量的返回字段尚未确认。');
    gap('keywordEnrichment', '补充关键词的返回字段尚未确认。');
  }
  if (!categoryId && !category && draft.asins?.length && !draft.object && !draft.keywords?.length) {
    const references = draft.asins.filter(asin => !rows('rankedRows').some(row => row.asin === asin));
    add('asins', 'asin_list', Math.ceil(references.length / 40), {}, { references });
    const details = draft.asins.filter(asin => !rows('details').some(row => row.asin === asin));
    add('details', 'asin_detail', Math.ceil(details.length / 20), {}, { references: details, top });
    gap('node', '请先选择类目，再查询市场汇总。');
    return quote();
  }
  if (!categoryId) {
    // docs/mcp-catalog.md:5031–5037,5043–5046. Resolve a full path before dependent requests.
    if (search && search.arguments.marketplace === market && search.arguments.keyword === scope.keyword) {
      const options = search.data.items.filter(item => item.categoryId).map(item => ({
        value: item.categoryId.replaceAll(':', '_'), label: item.name, path: item.nodePath?.join(' / ') ?? item.name,
      }));
      if (options.length !== 1) {
        choices.push(...options);
        gap('node', options.length ? '找到多个类目，请选择一个。' : '未找到匹配的类目。');
        return quote();
      }
      categoryId = options[0].value.replaceAll('_', ':');
    } else {
      if (scope.keyword) add('node', 'category_search', 1, { keyword: scope.keyword });
      else gap('node', '请补充类目或产品名称。');
      return quote();
    }
  }
  const totals = rows('marketTotals');
  const latest = group && latestCompleteMonth(group.marketTotals);
  const periods = latest ? monthsEndingAt(latest, months) : [];
  const report = { categoryId, sampleCount: top };
  if (!totals.some(row => row.period === 'LAST_30_DAYS')) {
    add('overview', 'category_report_detail', 1, { ...report, dataRange: 'LAST_30_DAYS' });
  }
  if (!latest || periods.some(period => !totals.some(row => row.period === period))) {
    add('marketTotals', 'category_report_detail', 1, { ...report, dataRange: 'LAST_24_MONTHS' });
  }
  if (category && !rows('priceBands').length) {
    add('priceBands', 'category_trend', 1, { categoryId, metrics: ['price'], topN: top });
  }
  if (category && !rows('demand').length) add('demand', 'category_demand_report', 1, { categoryId, days: 365 });
  const ranked = rows('rankedRows').filter(row => !row.supplement);
  const current = ranked.filter(row => row.period === 'near30' && row.rank <= top);
  const list = { orderField: 'total_units', desc: true, bestSellingVariant: true };
  const main = { ...list, categoryId };
  const cursors = [0, 100].filter(cursor => cursor < top
    && !current.some(row => row.rank > cursor && row.rank <= cursor + 100));
  add('currentRanks', 'asin_list', cursors.length, main, { cursors });
  const supplement = category || /^(none|不补样|仅主类目)$/i.test(draft.supplementScope ?? '') ? 0 : [2, 3, 6][tier];
  const extra = Array.from({ length: supplement }, (_, index) => index * 100)
    .filter(cursor => !group?.supplementPages?.includes(cursor));
  add('supplement', 'asin_list', extra.length, { ...list, keyword: scope.keyword }, { cursors: extra });
  const historyPages = category ? Math.min([4, 10, 24][tier], months) * top / 100 : [0, 6, 12][tier];
  const cachedPages = unique(ranked.filter(row => periods.includes(row.period) && row.rank <= top)
    .map(row => row.period + ':' + Math.floor((row.rank - 1) / 100)));
  const historical = Math.max(0, historyPages - cachedPages.length);
  if (latest || steps.some(step => step.stepId === 'marketTotals')) {
    add('historicalRanks', 'asin_list', historical, main, { top, months });
  } else if (historical) gap('historicalRanks', '缺少可查询的月报月份。', historical);
  const references = (draft.asins ?? []).filter(asin =>
    !rows('rankedRows').some(row => row.period === 'near30' && row.asin === asin)
    && !rows('variants').some(row => row.childAsin === asin));
  add('asins', 'asin_list', Math.ceil(references.length / 40), {}, { references });

  const haveList = current.length || steps.some(step => ['currentRanks', 'supplement', 'asins'].includes(step.stepId));
  const detailTarget = category ? top : [40, 100, 200][tier];
  const parents = unique(current.map(row => row.parentAsin ?? row.asin));
  // The committed category snapshot already checked every representative, including null listing dates.
  const covered = category ? parents.filter(parent => current.some(row =>
    (row.parentAsin ?? row.asin) === parent && row.detailFetched !== false)).length
    : unique(rows('details').map(row => row.asin)).length;
  const needed = category ? parents.length - covered + (steps.some(step => step.stepId === 'currentRanks') ? cursors.length * 100 : 0)
    : Math.max(references.length, detailTarget - covered);
  if (haveList) add('details', 'asin_detail', Math.ceil(needed / 20), {}, { top: detailTarget, references, count: needed });
  else if (needed) gap('details', '缺少榜单商品，无法查询详情。', needed);
  const variants = unique(rows('variants').filter(row => (!category || parents.includes(row.parentAsin))
    && (row.purchaseSignalUnits != null || row.signalObservedOn != null)).map(row => row.childAsin));
  const variantCount = Math.max(0, (category ? [0, 400, 800] : [80, 200, 400])[tier] - variants.length);
  if (steps.some(step => step.stepId === 'details') || rows('variants').length) {
    add('variants', 'asin_list', Math.ceil(variantCount / 40), {
      includeFields: ['asin', 'parent', 'price', 'currency', 'amzUnit', 'amzUnitDate', 'availableDate'],
    }, { count: variantCount, top });
  } else if (variantCount) gap('variants', '缺少子体清单。', variantCount);
  const reviews = Math.max(0, (category ? [0, 200, 500] : [40, 80, 400])[tier] - rows('reviews').length);
  if (haveList) add('reviews', 'asin_review_list', Math.ceil(reviews / 20), category ? {} : { star: [1, 2, 3] },
    { count: reviews });
  else if (reviews) gap('reviews', '缺少可查询评论的商品。', reviews);
  const terms = unique(draft.keywords?.length ? draft.keywords : [scope.keyword]);
  const missingTerms = terms.filter(term => !rows('keywords').some(row => row.term === term));
  if (!category && (draft.keywords?.length || !rows('keywords').length)) {
    add('demand', 'keyword_batch_info', Math.ceil(missingTerms.length / 20), {}, { terms: missingTerms });
  }
  const trendCount = Math.max(0, (category ? [0, 5, 10] : [0, 2, 4])[tier]
    - unique(rows('keywords').filter(row => row.month).map(row => row.term)).length);
  if (!category || rows('demand').length || steps.some(step => step.stepId === 'demand')) {
    add('keywords', 'keyword_trend', trendCount, { metrics: ['searchVolume', 'purchaseVolume', 'purchaseRate'] },
      { terms: category ? [] : terms });
  } else if (trendCount) gap('keywords', '缺少可查询趋势的需求词。', trendCount);
  return quote();
}

// Resolve after preceding steps have been merged, bounded by the original quote.
export function requestsForStep(step, snapshot) {
  const { stepId, entry, params, calls } = step;
  if (['historicalRanks', 'details', 'variants', 'reviews', 'keywords'].includes(stepId)
      && (snapshot.market !== params.marketplace || (snapshot.scopeId ? snapshot.scopeId !== step.scopeId : !step.reuse))) {
    return [];
  }
  const group = snapshot[entry];
  const current = group.rankedRows.rows.filter(row => row.period === 'near30').toSorted((a, b) => a.rank - b.rank);
  if (step.cursors) return step.cursors.map(cursor => ({ ...params, page: { cursor, size: 100 } }));
  if (stepId === 'historicalRanks') {
    const end = latestCompleteMonth(group.marketTotals);
    if (!end) return [];
    const periods = monthsEndingAt(end, step.months).reverse();
    return periods.flatMap(period => [0, 100].filter(cursor => cursor < step.top &&
      !group.rankedRows.rows.some(row => row.period === period && row.rank > cursor && row.rank <= cursor + 100))
      .map(cursor => ({ ...params, dataMonth: period.replace('-', ''), page: { cursor, size: 100 } }))).slice(0, calls);
  }
  if (stepId === 'asins') return batches(step.references, 40).map(asins => ({ ...params, asins }));
  if (stepId === 'details') {
    const seen = new Set();
    const representatives = current.filter(row => {
      const parent = row.parentAsin ?? row.asin;
      if (seen.has(parent) || (entry === 'category' && row.rank > step.top)) return false;
      seen.add(parent);
      return entry === 'category' ? row.detailFetched === false : !group.details.rows.some(item => item.asin === row.asin);
    });
    const ids = unique([...step.references, ...representatives.map(row => row.asin)]);
    return batches(ids.slice(0, step.count ?? calls * 20), 20).map(asins => ({ ...params, asins }));
  }
  if (stepId === 'variants') {
    const parents = new Set(current.filter(row => row.rank <= step.top).map(row => row.parentAsin ?? row.asin));
    const ids = unique(group.variants.rows.filter(row => (entry !== 'category' || parents.has(row.parentAsin))
      && row.purchaseSignalUnits == null && row.signalObservedOn == null).map(row => row.childAsin));
    return batches(ids.slice(0, step.count), 40).map(asins => ({ ...params, asins }));
  }
  if (stepId === 'reviews') {
    const samples = unique(current.map(row => row.asin));
    if (!samples.length) return [];
    return Array.from({ length: calls }, (_, index) => {
      const asin = samples[index % samples.length];
      const offset = group.reviews.rows.filter(row => row.sampledAsin === asin).length
        + Math.floor(index / samples.length) * 20;
      return { ...params, asin, offset, limit: Math.min(20, step.count - index * 20) };
    });
  }
  if (step.tool === 'keyword_batch_info') return batches(step.terms, 20).map(keywords => ({ ...params, keywords }));
  if (stepId === 'keywords') {
    const terms = unique([...step.terms, ...(group.demand ?? group.keywords).rows.map(row => row.term)]);
    return terms.filter(term => !group.keywords.rows.some(row => row.month && row.term === term))
      .slice(0, calls).map(keyword => ({ ...params, keyword }));
  }
  return [params];
}
