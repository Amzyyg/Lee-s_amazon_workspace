import { createHash } from 'node:crypto';

export const PRODUCT_BENCHMARK_ASINS = 'benchmark.eligible-asins';

function groupBy(rows, key) {
  return Map.groupBy(rows, key);
}

function representatives(rows) {
  const parents = new Map();
  for (const row of rows.toSorted((a, b) => a.rank - b.rank)) {
    const key = row.parentAsin ?? row.asin;
    if (!parents.has(key)) parents.set(key, row);
  }
  return [...parents.values()];
}

function sum(values) {
  const known = values.filter(value => value != null);
  return known.length ? known.reduce((total, value) => total + value, 0) : null;
}

function median(values) {
  const sorted = values.filter(value => value != null).toSorted((a, b) => a - b);
  if (!sorted.length) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function percent(numerator, denominator) {
  return numerator == null || !denominator ? null : numerator * 100 / denominator;
}

function sourceRefs(rows) {
  const bySource = groupBy(rows, row => row.sourceFile);
  return [...bySource].map(([sourceFile, group]) => ({
    sourceFile, sourceRows: [...new Set(group.map(row => row.sourceRow).filter(Number.isInteger))],
  }));
}

const metricLabels = {
  units: '估算销量', revenue: '估算销售额', yoy: '同比变化', share: '占比',
  parents: '系列数', links: '链接数', age: '上架时长', ratings: '星级与评分人数',
  bands: '价格带分布', lengths: '长度分布', terms: '需求词', trend: '需求趋势',
  'roster-parents': '有变体清单的系列数', 'declared-children': '已声明子体数',
  'current-rows': '当期榜单行数', 'distinct-asins': '去重商品数',
  'current-parents': '当期榜单系列数', 'family-membership': '榜单入选情况',
  'representative-parents': '代表系列数', 'representative-units': '代表规格估算销量',
  'nozzle-inclusion': '随箱喷头情况', 'written-count': '文字评论总数',
  median: '市场标价中位数', 'median-without-series-leader': '去掉头部系列后的销量中位数',
  matrix: '属性矩阵', benchmarks: '对标候选', 'observed-rows': '有订单读数的子体数',
  total: '报告订单量', positive: '订单读数为正的子体数',
  'explicit-zero': '订单读数明确为零的子体数', count: '低星评论数',
  rows: '低星评论明细', breakdown: '低星评论分布', paired: '同月对比',
};

function metricLabel(id) {
  const parts = id.split('.');
  const field = parts.at(-1);
  const cutoff = /^cr(\d+)$/.exec(field);
  if (cutoff) {
    const group = parts.find(part => ['brand', 'parent', 'seller', 'series'].includes(part));
    const name = { brand: '品牌', parent: '系列', seller: '卖家', series: '系列' }[group];
    const prefix = parts.includes('without-leader') ? '去掉第一品牌后' : '';
    return `${prefix}前 ${cutoff[1]} ${name}销量占比`;
  }
  if (parts.includes('amz')) return `自营链接${field === 'links' ? '数' : '占比'}`;
  if (parts[0] === 'types' && !metricLabels[field]) return '产品类型分布';
  if (parts[0] === 'child-orders' && parts[1] === 'length') {
    const length = parts.slice(2).join('.');
    return (length === 'unknown' ? '规格未知' : length.replace('-', ' ')) + ' · 子体报告订单量';
  }
  return metricLabels[field];
}

function monthLabel(value) {
  const [year, month] = value.split('-');
  return year + ' 年 ' + Number(month) + ' 月';
}

export function evidenceWindowLabel({ start, end, observedAt }) {
  if ([start, end].some(value => value === 'near30' || value === 'LAST_30_DAYS')) return '近 30 天';
  const date = value => /^\d{4}-\d{2}/.test(value ?? '') ? value.slice(0, 10) : null;
  const first = date(start);
  const last = date(end);
  if (first && last) return first === last ? first : first + ' 至 ' + last;
  const observed = date(observedAt);
  return observed ? '截至 ' + observed + ' 的样本' : '当前样本';
}

function evidenceLabel(id, label, window) {
  const [group, period, third, fourth] = id.split('.');
  if (group === 'market') {
    const time = period === 'month' ? monthLabel(third) : period === 'apr-jul' ? third + ' 年 4–7 月'
      : period === 'latest-12' ? '最近 12 个完整月' : period === 'last-30-days' || period === 'LAST_30_DAYS'
        ? '近 30 天' : monthLabel(period);
    return '类目月报 · ' + time + ' · ' + label;
  }
  if (group === 'types' && period === 'apr-jul') {
    const metrics = { units: '估算销量', share: '销量份额', yoy: '销量同比', 'share-change': '销量份额同比变化' };
    const metric = metrics[id.split('.').at(-1)];
    return (fourth === 'unknown' ? '类型未知' : fourth) + ' · ' + third + ' 年 4–7 月' + metric;
  }
  if (group === 'types' && period === 'near30') {
    if (!third) return '近 30 天 · ' + label;
    const type = third === 'unknown' ? '类型未知' : third;
    return type + ' · 近 30 天 · ' + label.replace(type + ' · ', '');
  }
  if (group === 'types') return monthLabel(period) + ' · ' + label;
  if (group === 'rank') {
    const rank = period === 'month' ? fourth : period;
    const time = period === 'month' ? monthLabel(third) : '近 30 天';
    return time + '排名 ' + rank.replace('-', '–') + ' · ' + label;
  }
  if (group === 'length') {
    const key = /^length\.(.+?)\.(?:brand|series|units|matrix|benchmarks|price)(?:\.|$)/.exec(id)?.[1];
    if (key) return '代表规格 ' + (key === 'unknown' ? '未知' : key.replace('-', ' ')) + ' · 近 30 天 · '
      + label.replace('代表规格 ' + (key === 'unknown' ? '未知' : key) + ' · ', '');
  }
  if (group === 'demand' && period === 'trend') return label;
  return evidenceWindowLabel(window) + ' · ' + label;
}

const unavailableReasons = {
  'reviews.written-count': '快照未包含文字评论总数字段',
  'attributes.nozzle-inclusion': '快照未记录代表规格是否随箱附带喷头',
};

const displayUnits = {
  units: '件', parents: '款', brands: '个', children: '个', links: '条', orders: '单', reviews: '条',
  ratings: '个', searches: '次', purchases: '单', offers: '个', stars: '星', ratio: '倍',
  'percentage-points': '个百分点',
};
const specialUnits = new Set(['unknownCurrency', 'percent', 'boolean', 'asin', 'asin-list', 'rows', 'breakdown', 'candidates']);
const currencies = new Set(Intl.supportedValuesOf('currency'));
const numberDisplay = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 2 });

export function formatEvidenceDisplay(value, unit) {
  if (!Object.hasOwn(displayUnits, unit) && !specialUnits.has(unit) && !currencies.has(unit)) {
    throw new TypeError('Unknown evidence unit: ' + unit);
  }
  if (unit === 'unknownCurrency') return null;
  if (typeof value === 'string') return value;
  if (typeof value === 'boolean') return value ? '是' : '否';
  if (!Number.isFinite(value)) return null;
  const formatted = numberDisplay.format(value);
  if (unit === 'GBP') return '£' + formatted;
  if (currencies.has(unit)) return unit + ' ' + formatted;
  if (unit === 'percent') return formatted + '%';
  return formatted + ' ' + displayUnits[unit];
}

function makeEmitter(entry, evidence, currency) {
  return (id, value, unit, set, rows, denominator, missingCount = 0, periods, options = {}) => {
    if (unit === 'GBP') {
      unit = currency;
      if (currency === 'unknownCurrency') {
        value = null;
        options = { ...options, reason: '金额币种未知。' };
      }
    }
    const observations = [...new Set(rows.flatMap(row => id.includes('detail-date') || id.includes('recent')
      ? [row.detailSource?.observedAt ?? row.observedAt] : [row.observedAt]).filter(Boolean))].sort();
    const window = {
      start: periods?.[0] ?? set.windowStart,
      end: periods?.[1] ?? set.windowEnd,
      observedAt: observations.at(-1) ?? set.observedAt,
    };
    evidence.push({
      id: `${entry}.${id}`, label: evidenceLabel(id, options.label ?? metricLabel(id), window), value, unit,
      display: formatEvidenceDisplay(value, unit), scope: options.scope ?? entry, window, denominator, missingCount,
      ...(observations.length > 1 ? { observationTimes: observations } : {}),
      sourceRefs: rows.length ? sourceRefs(rows) : set.sources.map(sourceFile => ({ sourceFile, sourceRows: [] })),
      ...(value === null ? { reason: options.reason ?? unavailableReasons[id] ?? '快照没有足够的已知且可比的数据' } : {}),
    });
  };
}

function emitFields(emit, prefix, label, set, rows, fields, periods, reason) {
  for (const [key, name, unit, value, denominator, missing] of fields) {
    emit(`${prefix}.${key}`, value, unit, set, rows, denominator, missing, periods,
      { label: `${label} · ${name}`, reason });
  }
}

function emitNumeric(emit, id, unit, set, rows, field, calculate = sum, periods) {
  const values = rows.map(row => row[field]);
  const knownCount = values.filter(value => value != null).length;
  emit(id, calculate(values), unit, set, rows, knownCount, rows.length - knownCount, periods);
}

function shares(rows, field) {
  const ranked = [...groupBy(rows.filter(row => row[field] != null), row => row[field])]
    .map(([key, group]) => ({ key, units: sum(group.map(row => row.estimatedMonthlyUnits)) }))
    .filter(group => group.units != null)
    .sort((a, b) => b.units - a.units || String(a.key).localeCompare(String(b.key), 'en'));
  return ranked;
}

function concentration(emit, prefix, set, rows, field, cutoffs, refs = rows) {
  const grouped = shares(rows, field);
  const total = sum(rows.map(row => row.estimatedMonthlyUnits));
  const missing = rows.filter(row => row[field] == null || row.estimatedMonthlyUnits == null).length;
  for (const n of cutoffs) {
    const units = sum(grouped.slice(0, n).map(row => row.units));
    emit(`${prefix}.cr${n}`, percent(units, total), 'percent', set, refs, total, missing, ['near30', 'near30']);
  }
  return grouped[0]?.key;
}

function pairedChange(emit, id, set, prior, current, previous, period) {
  const missing = [prior?.estimatedUnits == null ? previous : null, current?.estimatedUnits == null ? period : null]
    .filter(Boolean);
  const comparable = prior?.sampleCount != null && prior.sampleCount === current?.sampleCount;
  const change = missing.length || !comparable ? null
    : percent(current.estimatedUnits - prior.estimatedUnits, prior.estimatedUnits);
  emit(id, change, 'percent', set, [prior, current].filter(Boolean),
    prior?.estimatedUnits ?? null, missing.length, [previous, period],
    { reason: missing.length ? missingMonthsReason(missing) : !comparable ? '同月样本规模不可比。' : undefined });
}

export function monthsEndingAt(end, count) {
  const [year, month] = end.split('-').map(Number);
  return Array.from({ length: count }, (_value, index) =>
    new Date(Date.UTC(year, month - count + index, 1)).toISOString().slice(0, 7));
}

export function latestCompleteMonth(set) {
  const observedMonth = set.observedAt?.slice(0, 7);
  if (observedMonth) return monthsEndingAt(observedMonth, 2)[0];
  return set.rows.map(row => row.period).filter(period => /^\d{4}-\d{2}$/.test(period)).sort().at(-1);
}

function missingMonthsReason(months) {
  return `缺少月份数据：${months.join('、')}。`;
}

function seasonMonths(year) {
  return monthsEndingAt(`${year}-07`, 4);
}

function completeMonthTotal(emit, id, unit, set, months, periods, field) {
  const covered = periods.flatMap(period => months.get(period) ?? []);
  const missing = periods.filter(period => months.get(period)?.[field] == null);
  emit(id, missing.length ? null : sum(covered.map(row => row[field])), unit, set, covered,
    covered.length, missing.length, [periods[0], periods.at(-1)], {
      reason: missing.length ? missingMonthsReason(missing) : undefined,
    });
}

function categoryMonthly(emit, set) {
  const rows = set.rows.filter(row => /^\d{4}-\d{2}$/.test(row.period)).toSorted((a, b) => a.period.localeCompare(b.period));
  const months = new Map(rows.map(row => [row.period, row]));
  const end = latestCompleteMonth(set);
  const recent = end ? monthsEndingAt(end, 12) : [];
  for (const [field, unit, id] of [
    ['estimatedUnits', 'units', 'units'], ['revenueGbp', 'GBP', 'revenue'],
  ]) {
    if (recent.length) completeMonthTotal(emit, `market.latest-12.${id}`, unit, set, months, recent, field);
    for (const row of rows) {
      emitNumeric(emit, `market.month.${row.period}.${id}`, unit, set, [row], field, sum, [row.period, row.period]);
    }
    const near = set.rows.filter(row => row.period === 'LAST_30_DAYS');
    emitNumeric(emit, `market.last-30-days.${id}`, unit, set, near, field, sum,
      ['LAST_30_DAYS', 'LAST_30_DAYS']);
  }
  for (const period of recent) {
    const previous = `${Number(period.slice(0, 4)) - 1}${period.slice(4)}`;
    pairedChange(emit, `market.month.${period}.yoy`, set, months.get(previous), months.get(period), previous, period);
  }
  const years = [...new Set(rows.map(row => row.period.slice(0, 4)))];
  for (const year of years) {
    completeMonthTotal(emit, `market.apr-jul.${year}.units`, 'units', set, months, seasonMonths(year), 'estimatedUnits');
  }
  for (const row of set.rows) {
    const amzOptions = { scope: 'category · Top 200' };
    emit(`market.${row.period}.amz.links`, row.amzLinkCount, 'links', set, [row],
      row.sampleCount, Number(row.amzLinkCount == null), [row.period, row.period], amzOptions);
    emit(`market.${row.period}.amz.share`, percent(row.amzLinkCount, row.sampleCount), 'percent', set, [row],
      row.sampleCount, Number(row.amzLinkCount == null || row.sampleCount == null), [row.period, row.period], amzOptions);
  }
  return { years, recent };
}

function typeStats(rows) {
  const total = sum(rows.map(row => row.estimatedMonthlyUnits));
  return Object.fromEntries([...groupBy(rows, row => row.type)].map(([type, group]) => {
    const units = sum(group.map(row => row.estimatedMonthlyUnits));
    return [type ?? 'unknown', { parents: group.length, units, share: percent(units, total) }];
  }));
}

function categoryTypes(emit, set, current, { years, recent }) {
  const monthly = new Map();
  for (const [period, rows] of groupBy(set.rows.filter(row => row.period !== 'near30'), row => row.period)) {
    monthly.set(period, representatives(rows));
    for (const [rank, sample] of rankingSlices(rows)) {
      categorySellerEvidence(emit, `rank.month.${period}.${rank}`, set, sample, representatives(sample),
        rankScope[rank], [period, period]);
    }
  }
  for (const [period, rows] of [...monthly, ['near30', current]]) {
    emit(`types.${period}`, typeStats(rows), 'breakdown', set, rows, rows.length,
      rows.filter(row => row.type == null || row.estimatedMonthlyUnits == null).length, [period, period]);
  }
  for (const period of recent) {
    const previous = `${Number(period.slice(0, 4)) - 1}${period.slice(4)}`;
    const missing = [previous, period].filter(month => !monthly.has(month));
    const prior = monthly.get(previous) ?? [];
    const rows = monthly.get(period) ?? [];
    emit(`types.${period}.paired`, missing.length ? null : { prior: typeStats(prior), current: typeStats(rows) },
      'breakdown', set, [...prior, ...rows], { prior: prior.length, current: rows.length },
      missing.length + [...prior, ...rows].filter(row => row.type == null || row.estimatedMonthlyUnits == null).length,
      [previous, period], { reason: missing.length ? missingMonthsReason(missing) : undefined });
  }
  const seasons = new Map();
  const types = new Set([...monthly.values()].flat().concat(current).map(row => row.type));
  for (const year of years) {
    const season = seasonMonths(year);
    const window = [season[0], season.at(-1)];
    const missing = season.filter(month => !monthly.has(month));
    const rows = season.flatMap(month => monthly.get(month) ?? []);
    const groups = groupBy(rows, row => row.type);
    seasons.set(year, { rows, missing });
    const total = sum(rows.map(row => row.estimatedMonthlyUnits));
    for (const type of types) {
      const group = groups.get(type) ?? [];
      const units = missing.length ? null : sum(group.map(row => row.estimatedMonthlyUnits));
      const options = { reason: missing.length ? missingMonthsReason(missing) : undefined };
      emit(`types.apr-jul.${year}.${type ?? 'unknown'}.units`, units, 'units', set, group,
        group.length, missing.length + group.filter(row => row.estimatedMonthlyUnits == null).length, window, options);
      emit(`types.apr-jul.${year}.${type ?? 'unknown'}.share`, percent(units, total), 'percent',
        set, rows, total, missing.length + rows.filter(row => row.estimatedMonthlyUnits == null).length, window, options);
    }
  }
  for (const [year, season] of seasons) {
    const previous = String(Number(year) - 1);
    const prior = seasons.get(previous) ?? { rows: [], missing: seasonMonths(previous) };
    const missing = [...prior.missing, ...season.missing];
    const oldStats = typeStats(prior.rows);
    const stats = typeStats(season.rows);
    const refs = [...prior.rows, ...season.rows];
    for (const type of types) {
      const key = type ?? 'unknown';
      const before = missing.length ? null : oldStats[key]?.units ?? null;
      const after = missing.length ? null : stats[key]?.units ?? null;
      const oldShare = missing.length ? null : oldStats[key]?.share ?? null;
      const share = missing.length ? null : stats[key]?.share ?? null;
      emitFields(emit, `types.apr-jul.${year}.${key}`, `${type ?? '类型未知'} · ${year} 年春夏`, set, refs, [
        ['yoy', '估算销量同比', 'percent', after == null || before == null ? null : percent(after - before, before),
          before, missing.length || Number(before == null) + Number(after == null)],
        ['share-change', '销量占比变化', 'percentage-points', share == null || oldShare == null ? null : share - oldShare,
          { prior: prior.rows.length, current: season.rows.length }, missing.length || Number(share == null) + Number(oldShare == null)],
      ], [`${previous}-04`, `${year}-07`], missing.length ? missingMonthsReason(missing) : undefined);
    }
  }
}

function ageLimit(observedAt, months) {
  const date = new Date(observedAt);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() - months);
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, lastDay));
  return date.toISOString().slice(0, 10);
}

function ageBands(emit, prefix, set, rows, type) {
  const boundaries = [3, 6, 12, 16];
  const labels = ['under-3', '3-to-6', '6-to-12', '12-to-16', '16-plus', 'unknown'];
  const groups = groupBy(rows, row => row.listedOn == null ? 'unknown'
    : labels[boundaries.filter(months => row.listedOn <= ageLimit(row.observedAt ?? set.observedAt, months)).length]);
  const total = sum(rows.map(row => row.estimatedMonthlyUnits));
  const result = Object.fromEntries(labels.map(label => {
    const group = groups.get(label) ?? [];
    const units = sum(group.map(row => row.estimatedMonthlyUnits));
    return [label, {
      parents: group.length, estimatedUnits: units, share: percent(units, total),
      medianRatingCount: median(group.map(row => row.ratingCount)),
      under100RatingCount: group.filter(row => row.ratingCount != null && row.ratingCount < 100).length,
      missingRatingCount: group.filter(row => row.ratingCount == null).length,
    }];
  }));
  const files = new Set(rows.map(row => row.sourceFile));
  const detailRefs = set.sources.filter(sourceFile => !files.has(sourceFile)).map(sourceFile => ({ sourceFile }));
  emit(`${prefix}.age`, result, 'breakdown', set, [...rows, ...detailRefs], rows.length,
    result.unknown.parents, ['near30', 'near30']);
  const names = ['不足三个月', '三至不足六个月', '六至不足十二个月', '十二至不足十六个月', '十六个月及以上', '日期未知'];
  for (const [index, label] of labels.entries()) {
    const group = groups.get(label) ?? [];
    const stats = result[label];
    const name = type ? `${type} · ${names[index]}` : names[index];
    emitFields(emit, `${prefix}.age.${label}`, name, set, [...group, ...detailRefs], [
      ['parents', '系列数', 'parents', stats.parents, rows.length, result.unknown.parents],
      ['units', '估算销量', 'units', stats.estimatedUnits, group.length,
        group.filter(row => row.estimatedMonthlyUnits == null).length],
      ['share', '销量占比', 'percent', stats.share, total, rows.filter(row => row.estimatedMonthlyUnits == null).length],
      ['rating-count.median', '评分人数中位数', 'ratings', stats.medianRatingCount, group.length, stats.missingRatingCount],
      ['rating-count.under-100', '低于百个评分的系列数', 'parents',
        group.length === stats.missingRatingCount && group.length ? null : stats.under100RatingCount,
        group.length, stats.missingRatingCount],
      ['detail-date.missing', '详情日期缺失', 'parents', group.filter(row => row.detailListedOn == null).length, group.length],
      ['detail-date.conflicting', '列表与详情日期冲突', 'parents',
        group.filter(row => row.listedOn != null && row.detailListedOn != null && row.listedOn !== row.detailListedOn).length,
        group.length],
    ], ['near30', 'near30']);
  }
  emitFields(emit, `${prefix}.age`, type ?? '上架日期核对', set, [...rows, ...detailRefs], [
    ['detail-date.missing', '详情日期缺失', 'parents', rows.filter(row => row.detailListedOn == null).length, rows.length],
    ['detail-date.conflicting', '列表与详情日期冲突', 'parents',
      rows.filter(row => row.listedOn != null && row.detailListedOn != null && row.listedOn !== row.detailListedOn).length,
      rows.length],
  ], ['near30', 'near30']);
}

function currentTypeEvidence(emit, set, links) {
  const current = representatives(links);
  const top = representatives(links.filter(row => row.rank <= 100));
  const next = representatives(links.filter(row => row.rank > 100));
  const total = sum(current.map(row => row.estimatedMonthlyUnits));
  const window = ['near30', 'near30'];
  for (const [type, rows] of groupBy(current, row => row.type)) {
    const name = type ?? '类型未知';
    const prefix = `types.near30.${type ?? 'unknown'}`;
    const prices = rows.map(row => row.priceGbp);
    const rating = rows.map(row => row.rating).filter(value => value != null);
    const units = sum(rows.map(row => row.estimatedMonthlyUnits));
    const brands = shares(rows, 'brand');
    const brandUnits = sum(brands.slice(0, 3).map(brand => brand.units));
    const seriesUnits = shares(rows, 'parentAsin')[0]?.units ?? null;
    emitFields(emit, prefix, name, set, rows, [
      ['parents', '系列数', 'parents', rows.length, current.length],
      ['units', '估算销量', 'units', units, rows.length, rows.filter(row => row.estimatedMonthlyUnits == null).length],
      ['price.median', '标价中位数', 'GBP', median(prices), prices.filter(value => value != null).length,
        prices.filter(value => value == null).length],
      ['brand.cr3', '前三品牌销量占比', 'percent', percent(brandUnits, units), units,
        rows.filter(row => row.brand == null || row.estimatedMonthlyUnits == null).length],
      ['brand.cr1', '第一品牌销量占比', 'percent', percent(brands[0]?.units, units), units],
      ['series.cr1', '第一款销量占比', 'percent', percent(seriesUnits, units), units],
      ['rating.mean', '平均星级', 'stars', rating.length ? sum(rating) / rating.length : null,
        rating.length, rows.length - rating.length],
    ], window);
    emitFields(emit, prefix, name, set, current, [
      ['share', '销量占比', 'percent', percent(units, total), total,
        current.filter(row => row.estimatedMonthlyUnits == null).length],
    ], window);
    for (const [ranks, sample] of [['1-100', top], ['101-200', next]]) {
      emitFields(emit, prefix, name, set, sample, [
        [`rank.${ranks}.parents`, `排名 ${ranks} 系列数`, 'parents',
          sample.filter(row => row.type === type).length, sample.length, sample.filter(row => row.type == null).length],
      ], window);
    }
    ageBands(emit, prefix, set, rows, name);
  }
}

const rankScope = {
  '1-100': 'category · Top 100',
  '101-200': 'category · 排名 101–200',
  '1-200': 'category · Top 200',
};

function rankingSlices(links) {
  return [
    ['1-100', links.filter(row => row.rank <= 100)],
    ['101-200', links.filter(row => row.rank > 100 && row.rank <= 200)],
    ['1-200', links],
  ];
}

function categorySellerEvidence(emit, prefix, set, links, rows, scope, window) {
  const unknown = links.filter(row => row.isAmz == null).length;
  const count = links.length && !unknown ? links.filter(row => row.isAmz === true).length : null;
  const amzOptions = { scope, reason: unknown ? '榜段有链接缺少自营标识，无法计算完整榜段的自营链接数与占比。' : undefined };
  emit(`${prefix}.amz.links`, count, 'links', set, links, links.length, unknown, window, amzOptions);
  emit(`${prefix}.amz.share`, percent(count, links.length), 'percent', set, links, links.length, unknown, window, amzOptions);
  const missing = rows.filter(row => row.seller == null || row.estimatedMonthlyUnits == null).length;
  const total = sum(rows.map(row => row.estimatedMonthlyUnits));
  const units = missing ? null : sum(shares(rows, 'seller').slice(0, 10).map(row => row.units));
  emit(`${prefix}.seller.cr10`, percent(units, total), 'percent', set, rows, total, missing, window, {
    scope, reason: missing ? '榜段有系列缺少卖家或销量字段，无法计算完整榜段的卖家集中度。' : undefined,
  });
}

function categoryRankSlice(emit, rank, set, links) {
  const prefix = `rank.${rank}`;
  const rows = representatives(links);
  const window = ['near30', 'near30'];
  emit(`${prefix}.parents`, rows.length, 'parents', set, rows, links.length, 0, window);
  emitNumeric(emit, `${prefix}.units`, 'units', set, rows, 'estimatedMonthlyUnits', sum, window);
  for (const [field, label] of [['parentAsin', 'parent'], ['brand', 'brand']]) {
    concentration(emit, `${prefix}.${label}`, set, rows, field, [10]);
  }
  categorySellerEvidence(emit, prefix, set, links, rows, rankScope[rank], window);
  ageBands(emit, prefix, set, rows);
  const rated = rows.filter(row => row.rating != null);
  const weighted = rated.filter(row => row.estimatedMonthlyUnits != null);
  const weights = sum(weighted.map(row => row.estimatedMonthlyUnits));
  const ratings = {
    mean: rated.length ? sum(rated.map(row => row.rating)) / rated.length : null,
    weightedMean: weights ? sum(weighted.map(row => row.rating * row.estimatedMonthlyUnits)) / weights : null,
    below35: rated.filter(row => row.rating < 3.5).length,
    from35To43: rated.filter(row => row.rating >= 3.5 && row.rating <= 4.3).length,
    above43: rated.filter(row => row.rating > 4.3).length,
    medianRatingCount: median(rows.map(row => row.ratingCount)),
  };
  const missing = rows.filter(row => row.rating == null || row.ratingCount == null || row.estimatedMonthlyUnits == null).length;
  emit(`${prefix}.ratings`, ratings, 'breakdown', set, rows, { ratedParents: rated.length, weightedUnits: weights }, missing, window);
  emitFields(emit, `${prefix}.ratings`, '系列星级', set, rows, [
    ['mean', '平均星级', 'stars', ratings.mean, rated.length, rows.length - rated.length],
    ['weightedMean', '销量加权星级', 'stars', ratings.weightedMean, weights, rows.length - weighted.length],
    ['below35', '低于 3.5 星', 'parents', rated.length ? ratings.below35 : null, rated.length, rows.length - rated.length],
    ['from35To43', '3.5 至 4.3 星', 'parents', rated.length ? ratings.from35To43 : null, rated.length, rows.length - rated.length],
    ['above43', '高于 4.3 星', 'parents', rated.length ? ratings.above43 : null, rated.length, rows.length - rated.length],
    ['medianRatingCount', '评分人数中位数', 'ratings', ratings.medianRatingCount, rows.length, missing],
  ], window);
}

function emitRows(emit, id, set, fields, rows = set.rows) {
  emit(id, rows.map(row => Object.fromEntries(fields.map(field => [field, row[field]]))),
    'rows', set, rows, rows.length, rows.filter(row => fields.some(field => row[field] == null)).length);
}

export function reviewLength(row, variant) {
  const size = row.attributes?.split(' | ').find(part => /^size name:/i.test(part));
  const feet = size?.match(/(\d+(?:\.\d+)?)\s*(?:ft|feet)\b/i);
  const metres = size?.match(/(\d+(?:\.\d+)?)\s*m(?:etres?)?\b/i);
  // A nominal feet label is evidence only when the purchased ASIN and exact attributes match the roster.
  if (!feet && metres && variant?.attributes === row.attributes && variant.lengthUnit === 'ft') {
    return `${variant.length} ft`;
  }
  return feet ? `${feet[1]} ft` : metres ? `${metres[1]} m` : null;
}

export const reviewIssueLabels = {
  body: '管身爆裂、开裂或破洞', connector: '接头或龙头漏水、脱落',
  extension: '展开不足或回缩', kink: '打结、扭折或缠绕', other: '其他可识别问题', unclassified: '未归类',
};

const rupture = /\b(?:bursts?|bursting|explod(?:ed|es|ing)|splits?|splitting|cracks?|cracked|cracking|pinhole[s]?|pin holes?|holes?|punctur(?:ed|es?)|ripped|tears?|torn|popped|blew(?: up)?|bust(?:ed)?)\b|爆裂|爆管|开裂|裂开|破洞|刺穿|破裂/iu;
const bodyPart = /\b(?:hose itself|pipe itself|(?:inner|internal)\s+(?:lining|tube|hose)|hose body|seam|rubber hose|middle|midway|half\s*way|along the hose|through the material)\b|管身|管壁|内胆|管体|中段|中间/iu;
const connectorPart = /\b(?:connect(?:ion|or)s?|taps?|faucets?|fittings?|adapt(?:er|or)s?|joints?|couplings?|fitments?)\b|接头|接口|龙头|连接处/iu;
const sprayPart = /\b(?:nozzles?|spray\s*(?:head|gun)s?|sprayers?|sprinklers?)\b|喷枪|喷头/iu;
const leak = /\b(?:leak(?:s|ed|ing|age)?|leeking|drip(?:s|ped|ping)?|water (?:spray(?:s|ing)|spurt(?:s|ing)|squirt(?:s|ing)|shoot(?:s|ing))|spray(?:s|ing) everywhere)\b|漏水|渗漏|滴水|喷水/iu;
const detachment = /\b(?:detach(?:ed|es|ing)?|disconnect(?:ed|s|ing)?|fell off|falls off|comes off|came off|pull(?:ed|s) out|snapp?ed out|broke off|break(?:s|ing)? off|does(?:n't| not) stay (?:attached|connected)|failed at|bust(?:ed)? right at)\b|脱落|松脱|掉了|崩开|断开/iu;
const tooShort = /\b(?:not as long|too short|shorter than|short by|only (?:expands?|extends?|stretches?) to|stays the same length|(?:did not|didn't|does not|doesn't|would not|wouldn't|can't|cannot) (?:reach|stretch|extend|expand|stay expanded)|not \d+\s*(?:ft|feet|foot|metres?|m)(?![a-z])|reduce in length)\b|长度不足|达不到|展不开|伸不长|不够长/iu;
const shrinks = /\b(?:shrinks?|retracts?|contracts?|shrinking|retracting|contracting)\b|回缩|缩短/iu;
const duringUse = /\b(?:while|whilst|when|as soon as) (?:you|it|in|using|water|the pressure)|\b(?:in use|water is expelled|water flow|pressure drops)\b|使用时|喷水时|放水时/iu;
const tangles = /\b(?:kink(?:s|ed|ing)?|twist(?:s|ed|ing)?|tangl(?:e|es|ed|ing))\b|扭曲|扭结|打结|缠绕|扭折/iu;
const otherComplaint = /\b(?:missing|did(?: not|n't) fit|do(?:es)?(?: not|n't) fit|incompatib(?:le|ility)|does(?: not|n't) work|don't work|fell apart|broke|broken|failed|damaged|too (?:heavy|weak)|poor customer support|no response)\b|缺件|不兼容|装不上|客服不回复|损坏/iu;

// Match complaints by clause, suppress explicit negations, and leave vague or unsupported-language excerpts unclassified.
// A plain leak without a location is "other", not proof of a hose-body failure.
function classifyReviewIssues(excerpt) {
  const issues = new Set();
  const clauses = (excerpt ?? '').normalize('NFKC').toLowerCase().replaceAll('’', "'")
    .split(/[.!?;…。！？；，,—]|\s+(?:and|but)\s+/u);
  for (const raw of clauses) {
    const clause = raw.replace(/\b(?:never|no|doesn't|does not|didn't|did not|not)\s+(?:had\s+)?(?:any\s+)?(?:kink(?:s|ed|ing)?|twist(?:s|ed|ing)?|tangl(?:e|es|ed|ing)|leak(?:s|ed|ing|age)?|burst(?:s|ing)?|holes?|cracks?|splits?|punctures?)(?![\w-])|(?:没|无|不)(?:有)?(?:漏水|渗漏|打结|缠绕|扭折|爆裂|破洞|开裂)/gu, ' ');
    const hasBody = bodyPart.test(clause);
    const hasConnector = connectorPart.test(clause);
    const hasSpray = sprayPart.test(clause);
    const hasLeak = leak.test(clause);
    const body = (rupture.test(clause) && (hasBody || (!hasConnector && !hasSpray)))
      || (hasBody && (hasLeak || /\b(?:inner|internal) lining (?:failed|broke)\b/u.test(clause)));
    const connector = hasConnector && (hasLeak || detachment.test(clause) || /\b(?:break(?:s|ing)?|broke|broken)\b/u.test(clause));
    const extension = tooShort.test(clause) || (shrinks.test(clause) && duringUse.test(clause));
    const kink = tangles.test(clause);
    if (body) issues.add('body');
    if (connector) issues.add('connector');
    if (extension) issues.add('extension');
    if (kink) issues.add('kink');
    if (!body && !connector && !extension && !kink && (hasLeak || otherComplaint.test(clause))) issues.add('other');
  }
  return issues.size ? [...issues] : ['unclassified'];
}

function emitReviewIssues(emit, set, prefix, label, rows) {
  const unclassified = rows.filter(row => row.issues.includes('unclassified')).length;
  emit(`${prefix}.sample.count`, rows.length, 'reviews', set, rows, rows.length, unclassified, undefined,
    { label: `${label} · 低星样本量` });
  for (const [id, issue] of Object.entries(reviewIssueLabels)) {
    const matched = rows.filter(row => row.issues.includes(id));
    emit(`${prefix}.${id}.count`, matched.length, 'reviews', set, matched, rows.length, unclassified, undefined,
      { label: `${label} · 按关键词归类 · ${issue}` });
  }
}

function reviewEvidence(emit, set, sampled, rankByAsin, variants = [], hose = true) {
  const low = sampled.filter(row => row.stars >= 1 && row.stars <= 3);
  const countable = sampled.filter(row => row.stars != null);
  emit('reviews.low-star.count', countable.length ? low.length : null, 'reviews', set,
    sampled, sampled.length, sampled.length - countable.length);
  const variantsByAsin = new Map(variants.map(row => [row.childAsin, row]));
  const rows = low.map(row => ({
    ...row,
    reviewId: createHash('sha256').update(JSON.stringify([row.sourceFile, row.sourceRow])).digest('hex'),
    type: rankByAsin?.get(row.sampledAsin)?.type ?? null,
    length: reviewLength(row, variantsByAsin.get(row.childAsin)),
    issues: hose ? classifyReviewIssues(row.evidenceExcerpt) : [],
  }));
  emitRows(emit, 'reviews.low-star.rows', set,
    ['reviewId', 'sampledAsin', 'childAsin', 'stars', 'reviewedOn', 'type', 'length', 'attributes', 'evidenceExcerpt', 'issues'], rows);
  const classified = hose ? rows : [];
  if (classified.length) emitReviewIssues(emit, set, 'reviews.keyword.all', '全部低星样本', classified);
  for (const [length, group] of groupBy(classified, row => row.length?.replace(' ', '-') ?? 'unknown')) {
    emitReviewIssues(emit, set, 'reviews.keyword.length.' + length, '长度 ' + (length === 'unknown' ? '未知' : length), group);
  }
  for (const [asin, group] of groupBy(classified, row => row.sampledAsin ?? 'unknown')) {
    const label = '采样商品 ' + (asin === 'unknown' ? '未知' : asin);
    emitReviewIssues(emit, set, 'reviews.keyword.sample.' + asin, label, group);
    for (const [length, matching] of groupBy(group, row => row.length?.replace(' ', '-') ?? 'unknown')) {
      emitReviewIssues(emit, set, 'reviews.keyword.sample.' + asin + '.length.' + length,
        label + ' · 长度 ' + (length === 'unknown' ? '未知' : length), matching);
    }
  }
  for (const [stars, group] of groupBy(rows, row => row.stars)) {
    emitFields(emit, 'reviews.low-star', '低星评论', set, group, [
      [`stars.${stars}.count`, `${stars} 星条数`, 'reviews', group.length, rows.length],
    ]);
  }
  const byStars = Object.fromEntries([...groupBy(low, row => row.stars)].map(([stars, rows]) => [stars, rows.length]));
  const byPurchasedAttributes = [...groupBy(low, row => row.attributes)].map(([attributes, rows]) => ({
    attributes, reviews: rows.length, sampledAsins: [...new Set(rows.map(row => row.sampledAsin).filter(Boolean))],
  }));
  emit('reviews.low-star.breakdown', { byStars, byPurchasedAttributes }, 'breakdown', set, low, low.length,
    low.filter(row => row.attributes == null || row.sampledAsin == null).length);
}

function rowScalars(emit, prefix, set, keyOf, labelOf, fields) {
  for (const row of set.rows) {
    emitFields(emit, `${prefix}.${keyOf(row)}`, labelOf(row), set, [row],
      fields.map(([field, label, unit]) => [field, label, unit, row[field] ?? null, 1, Number(row[field] == null)]));
  }
}

function categoryEvidence(emit, category, currency, hose) {
  const { marketTotals, priceBands, demand, keywords, rankedRows, variants, reviews } = category;
  const periods = categoryMonthly(emit, marketTotals);
  const links = rankedRows.rows.filter(row => row.period === 'near30' && row.rank <= 200);
  const top = links.filter(row => row.rank <= 100);
  const parents = representatives(links);
  categoryTypes(emit, rankedRows, parents, periods);
  currentTypeEvidence(emit, rankedRows, links);
  for (const [rank, sample] of rankingSlices(links)) categoryRankSlice(emit, rank, rankedRows, sample);
  emitRows(emit, 'price.bands', priceBands, ['lowerGbp', 'upperGbp', 'linkCount']);
  rowScalars(emit, 'price.bands', priceBands, row => row.sourceRow, row => {
    const low = formatEvidenceDisplay(row.lowerGbp, currency);
    const high = formatEvidenceDisplay(row.upperGbp, currency);
    return low && high ? low + '–' + high + ' 价格带'
      : '价格带 ' + (row.sourceRow + 1) + (low ? '（下限 ' + low + '）' : '');
  }, [
    ['lowerGbp', '价格下限', 'GBP'], ['upperGbp', '价格上限', 'GBP'], ['linkCount', '链接数', 'links'],
  ]);
  const childRows = variants.rows.filter(row => row.childAsin != null);
  const children = [...groupBy(childRows, row => row.childAsin).values()].map(group => group[0]);
  const covered = new Set(children.map(row => row.parentAsin).filter(Boolean));
  emit('variants.roster-parents', covered.size, 'parents', variants, [...children, ...parents], parents.length,
    parents.length - covered.size, ['near30', 'near30']);
  emit('variants.declared-children', children.length, 'children', variants, children, covered.size,
    variants.rows.length - childRows.length, ['near30', 'near30']);
  const lengths = [...groupBy(children, row => lengthKey(row.length, row.lengthUnit))].map(([length, rows]) => ({
    length, parents: new Set(rows.map(row => row.parentAsin).filter(Boolean)).size,
    children: rows.length, medianPriceGbp: median(rows.map(row => row.priceGbp)),
    withPurchaseSignal: rows.filter(row => row.purchaseSignalUnits != null).length,
  }));
  emit('variants.lengths', lengths, 'breakdown', variants, children, children.length,
    children.filter(row => row.length == null || row.priceGbp == null || row.purchaseSignalUnits == null).length);
  for (const [length, rows] of groupBy(children, row => lengthKey(row.length, row.lengthUnit))) {
    const prices = rows.map(row => row.priceGbp);
    const withSignal = rows.filter(row => row.purchaseSignalUnits != null).length;
    emitFields(emit, `variants.lengths.${length}`, `变体长度 ${length === 'unknown' ? '未知' : length}`, variants, rows, [
      ['parents', '系列数', 'parents', new Set(rows.map(row => row.parentAsin).filter(Boolean)).size, covered.size],
      ['children', '已声明子体数', 'children', rows.length, children.length],
      ['price.median', '标价中位数', 'GBP', median(prices), prices.filter(value => value != null).length,
        prices.filter(value => value == null).length],
      ['purchase-signal.observed', '有购买读数的子体数', 'children', withSignal, rows.length, rows.length - withSignal],
    ]);
  }
  emitRows(emit, 'demand.terms', demand, ['term', 'searches', 'purchases', 'offerCount', 'purchaseRate', 'supplyDemandRatio']);
  emitRows(emit, 'demand.trend', keywords, ['term', 'month', 'searches', 'purchases', 'purchaseRate']);
  const demandFields = [
    ['searches', '搜索量', 'searches'], ['purchases', '购买量', 'purchases'], ['purchaseRate', '购买率', 'percent'],
  ];
  rowScalars(emit, 'demand.terms', demand, row => encodeURIComponent(row.term),
    row => `需求快照 · 关键词 ${row.term}`, [...demandFields, ['offerCount', '供给数', 'offers'], ['supplyDemandRatio', '供需比', 'ratio']]);
  rowScalars(emit, 'demand.trend', keywords, row => `${encodeURIComponent(row.term)}.${row.month}`,
    row => `关键词 ${row.term} · ${monthLabel(row.month)}`, demandFields);
  const topByAsin = new Map(top.map(row => [row.asin, row]));
  reviewEvidence(emit, reviews, reviews.rows.filter(row => topByAsin.has(row.sampledAsin)), topByAsin, [], hose);
  emit('reviews.written-count', null, 'reviews', rankedRows, parents, parents.length, parents.length);
}

function lengthKey(length, unit) {
  return length == null || unit == null ? 'unknown' : `${length}-${unit}`;
}

const lengthUnits = {
  ft: 'ft', foot: 'ft', feet: 'ft', 英尺: 'ft',
  m: 'm', metre: 'm', metres: 'm', meter: 'm', meters: 'm', 米: 'm',
  in: 'in', inch: 'in', inches: 'in', 英寸: 'in',
  cm: 'cm', 厘米: 'cm', mm: 'mm', 毫米: 'mm',
};

export function parseLengthSpecification(value) {
  const match = /^(\d+(?:\.\d+)?)\s*(?:-\s*)?([a-z]+|英尺|英寸|厘米|毫米|米)?$/i.exec(
    String(value ?? '').normalize('NFKC').trim());
  if (!match) return null;
  const key = match[2]?.toLowerCase();
  const unit = Object.hasOwn(lengthUnits, key) ? lengthUnits[key] : null;
  const length = Number(match[1]);
  if ((match[2] && !unit) || !Number.isFinite(length) || length <= 0) return null;
  return { length, unit: unit ?? null };
}

function productCleanup(emit, rankedRows, families, links) {
  const parents = representatives(links);
  const byAsin = new Set(links.map(row => row.asin).filter(Boolean));
  const membership = groupBy(links, row => row.matchClass);
  emit('cleanup.current-rows', links.length, 'links', rankedRows, links, links.length);
  emit('cleanup.distinct-asins', byAsin.size, 'links', rankedRows, links, links.length,
    links.filter(row => row.asin == null).length);
  emit('cleanup.current-parents', parents.length, 'parents', rankedRows, links, links.length);
  emit('cleanup.family-membership', {
    qualifyingParentRows: membership.get('qualified')?.length ?? 0,
    otherParentRows: membership.get('excluded')?.length ?? 0,
    strictQualifiedRows: null, provisionalRows: null, screeningExclusions: null,
  }, 'breakdown', rankedRows, links, links.length, links.length);
  emitFields(emit, 'cleanup.family-membership', '样本清理', rankedRows, links, [
    ['qualifyingParentRows', '入选父体关联榜单行', 'links', membership.get('qualified')?.length ?? 0, links.length],
    ['otherParentRows', '其他父体关联榜单行', 'links', membership.get('excluded')?.length ?? 0, links.length],
    ['strictQualifiedRows', '严格核验合格行', 'links', null, links.length, links.length],
    ['provisionalRows', '待核行', 'links', null, links.length, links.length],
    ['screeningExclusions', '筛选排除行', 'links', null, links.length, links.length],
  ], ['near30', 'near30']);
  emit('cleanup.representative-parents', families.rows.length, 'parents', families, families.rows, parents.length);
  const declared = families.rows.filter(row => row.rosterStatus === 'declared');
  emit('cleanup.roster-parents', declared.length, 'parents', families, declared, families.rows.length,
    families.rows.length - declared.length);
}

function productBenchmarks(emit, prefix, set, rows, refs) {
  const ranked = rows.filter(row => row.estimatedMonthlyUnits != null)
    .toSorted((a, b) => b.estimatedMonthlyUnits - a.estimatedMonthlyUnits || a.rank - b.rank);
  const high = ranked.filter(row => row.priceGbp != null && row.estimatedMonthlyUnits > 0)
    .toSorted((a, b) => b.priceGbp - a.priceGbp || a.rank - b.rank);
  const recent = ranked.find(row => row.detailListedOn > ageLimit(row.detailSource?.observedAt ?? row.observedAt ?? set.observedAt, 3));
  const candidate = row => row ? {
    asin: row.asin, parentAsin: row.parentAsin, brand: row.brand, priceGbp: row.priceGbp,
    estimatedMonthlyUnits: row.estimatedMonthlyUnits, listedOn: row.detailListedOn,
  } : null;
  const roles = [
    ['salesLeader', '销量领先', ranked[0]], ['middle', '中段', ranked[Math.floor(ranked.length / 2)]],
    ['highPriceComparison', '高价参照', high[0]], ['recentEntrant', '近期上架', recent],
    ['differentiated', '差异化候选', null],
  ];
  const window = ['near30', 'near30'];
  emit(`${prefix}.benchmarks`, Object.fromEntries(roles.map(([role, , row]) => [role, candidate(row)])),
    'candidates', set, refs, rows.length, rows.length, window);
  for (const [role, label, row] of roles) {
    const sources = row ? [row, row.family] : refs;
    emitFields(emit, `${prefix}.benchmarks.${role}`, label, set, sources, [
      ['asin', '商品 ASIN', 'asin', row?.asin ?? null, rows.length],
      ['price', '标价', 'GBP', row?.priceGbp ?? null, rows.length],
      ['units', '估算销量', 'units', row?.estimatedMonthlyUnits ?? null, rows.length],
    ], window);
  }
}

function productByLength(emit, ranked, rows) {
  for (const [length, group] of groupBy(rows, row => lengthKey(row.family.repLength, row.family.repLengthUnit))) {
    const prefix = `length.${length}`;
    const refs = group.flatMap(row => [row, row.family]);
    const window = ['near30', 'near30'];
    const units = sum(group.map(row => row.estimatedMonthlyUnits));
    const prices = group.map(row => row.priceGbp);
    const knownPriceCount = prices.filter(value => value != null).length;
    emit(`${prefix}.price.median`, median(prices), 'GBP', ranked, refs, knownPriceCount,
      group.length - knownPriceCount, window);
    const leader = concentration(emit, `${prefix}.brand`, ranked, group, 'brand', [1, 3, 5], refs);
    const remaining = group.filter(row => row.brand !== leader);
    concentration(emit, `${prefix}.brand.without-leader`, ranked, remaining, 'brand', [1, 3, 5],
      remaining.flatMap(row => [row, row.family]));
    const missingBrand = group.filter(row => row.brand == null || row.estimatedMonthlyUnits == null).length;
    const remainingUnits = leader === undefined || missingBrand ? null : remaining.length
      ? sum(remaining.map(row => row.estimatedMonthlyUnits)) : 0;
    emitFields(emit, `${prefix}.brand.without-leader`, `代表规格 ${length === 'unknown' ? '未知' : length}`, ranked, refs, [
      ['remaining-units', '去掉第一品牌后估算销量', 'units', remainingUnits, group.length, missingBrand],
      ['remaining-share', '去掉第一品牌后占原样本销量份额', 'percent', percent(remainingUnits, units), units, missingBrand],
      ['remaining-parents', '去掉第一品牌后系列数', 'parents', leader === undefined || missingBrand ? null : remaining.length,
        group.length, missingBrand],
    ], window);
    const seriesLeader = concentration(emit, `${prefix}.series`, ranked, group, 'parentAsin', [1, 3, 5], refs);
    const withoutSeriesLeader = group.filter(row => row.parentAsin !== seriesLeader);
    emitNumeric(emit, `${prefix}.units.median-without-series-leader`, 'units', ranked, withoutSeriesLeader,
      'estimatedMonthlyUnits', median, window);
    const matrix = {
      length, includesNozzle: null, parents: group.length,
      brands: new Set(group.map(row => row.brand).filter(Boolean)).size,
      estimatedUnits: units, medianPriceGbp: median(prices),
      recentParents: group.filter(row => row.detailListedOn > ageLimit(row.detailSource?.observedAt ?? row.observedAt ?? ranked.observedAt, 3)).length,
      unknownListingDates: group.filter(row => row.detailListedOn == null).length,
    };
    emit(`${prefix}.matrix`, matrix, 'breakdown', ranked, refs, group.length, group.length, window);
    emitFields(emit, `${prefix}.matrix`, `代表规格 ${length === 'unknown' ? '未知' : length}`, ranked, refs, [
      ['parents', '系列数', 'parents', matrix.parents, rows.length],
      ['brands', '品牌数', 'brands', matrix.brands, group.length, group.filter(row => row.brand == null).length],
      ['estimatedUnits', '估算销量', 'units', units, group.length, group.filter(row => row.estimatedMonthlyUnits == null).length],
      ['recentParents', '近期上架系列数', 'parents',
        matrix.unknownListingDates === group.length ? null : matrix.recentParents, group.length, matrix.unknownListingDates],
      ['unknownListingDates', '上架日期未知的系列数', 'parents', matrix.unknownListingDates, group.length],
      ['includesNozzle', '随箱喷头情况', 'boolean', matrix.includesNozzle, group.length, group.length],
    ], window);
    productBenchmarks(emit, prefix, ranked, group, refs);
  }
}

function productOrders(emit, set, variants) {
  const observed = set.rows.filter(row => row.reportedOrders != null);
  const missing = set.rows.length - observed.length;
  emit('child-orders.observed-rows', observed.length, 'children', set, observed, set.rows.length, missing);
  emitNumeric(emit, 'child-orders.total', 'orders', set, set.rows, 'reportedOrders');
  for (const [id, status] of [['positive', 'positive'], ['explicit-zero', 'explicitZero']]) {
    emit(`child-orders.${id}`, observed.length ? observed.filter(row => row.observationStatus === status).length : null,
      'children', set, observed, observed.length, missing);
  }
  const byChild = new Map(variants.rows.filter(row => row.childAsin != null).map(row => [row.childAsin, row]));
  const groups = groupBy(set.rows.filter(row => row.childAsin != null), row => {
    const variant = byChild.get(row.childAsin);
    return lengthKey(variant?.length, variant?.lengthUnit);
  });
  for (const [length, rows] of groups) {
    const known = rows.filter(row => row.reportedOrders != null);
    emit(`child-orders.length.${length}`, sum(known.map(row => row.reportedOrders)), 'orders', set,
      [...rows, ...rows.map(row => byChild.get(row.childAsin)).filter(Boolean)], known.length, rows.length - known.length);
  }
}

function productEvidence(emit, product, hose) {
  const { rankedRows, families, childOrders, variants, reviews } = product;
  const links = rankedRows.rows.filter(row => row.period === 'near30');
  productCleanup(emit, rankedRows, families, links);
  const isAsin = value => typeof value === 'string' && /^[A-Z0-9]{10}$/.test(value);
  const repRows = families.rows.filter(row => isAsin(row.repAsin));
  const childRows = variants.rows.filter(row => isAsin(row.childAsin));
  const eligible = [...new Set([...repRows.map(row => row.repAsin), ...childRows.map(row => row.childAsin)])];
  emit(PRODUCT_BENCHMARK_ASINS, eligible, 'asin-list', families, [...repRows, ...childRows], eligible.length, 0,
    ['near30', 'near30'], { label: '范围内可对标商品 ASIN' });
  const byAsin = new Map(links.map(row => [row.asin, row]));
  const rows = families.rows.map(family => ({ ...byAsin.get(family.repAsin), family }));
  const refs = rows.flatMap(row => [row, row.family]);
  const units = rows.map(row => row.estimatedMonthlyUnits);
  emit('sample.representative-units', sum(units), 'units', rankedRows, refs, rows.length,
    units.filter(value => value == null).length, ['near30', 'near30']);
  emit('attributes.nozzle-inclusion', null, 'boolean', rankedRows, refs, rows.length, rows.length);
  emit('reviews.written-count', null, 'reviews', rankedRows, refs, rows.length, rows.length);
  productByLength(emit, rankedRows, rows);
  productOrders(emit, childOrders, variants);
  reviewEvidence(emit, reviews, reviews.rows, undefined, variants.rows, hose);
}

export function buildEvidence(snapshot, scope) {
  const evidence = [];
  const legacyUK = !Object.hasOwn(snapshot, 'currency') && !snapshot.market
    && snapshot[scope]?.marketTotals.sources.some(source => source.includes('category_report_detail-UK-'));
  const currency = currencies.has(snapshot.currency) ? snapshot.currency : legacyUK ? 'GBP' : 'unknownCurrency';
  const emit = makeEmitter(scope, evidence, currency);
  if (scope === 'category') categoryEvidence(emit, snapshot.category, currency, snapshot.hose);
  else if (scope === 'product') productEvidence(emit, snapshot.product, snapshot.hose);
  else throw new TypeError('Invalid research scope');
  return evidence;
}

