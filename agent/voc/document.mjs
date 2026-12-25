const UNKNOWN = '未知';
const SEVERITY = { severe: '严重', moderate: '中等', minor: '轻微' };
const STAGE = { unboxing: '开箱', firstUse: '首次使用', earlyUse: '前两次使用', inUse: '使用中', unknown: '未写明' };
const SENTIMENT = { positive: '好评', neutral: '中性', negative: '差评' };
const HEALTH = { excellent: '优秀', good: '良好', fair: '一般', poor: '较差', verypoor: '很差' };
const DISPOSITION = {
  customer_damaged: '买家损坏', defective: '商品缺陷', sellable: '可售',
  carrier_damaged: '承运商损坏', damaged: '已损坏',
};
const REASON = {
  damaged_by_carrier: '承运商损坏', damaged_by_fc: '运营中心损坏', defective: '商品有缺陷',
  extra_item: '收到多余商品', found_better_price: '找到更低价格',
  missed_estimated_delivery: '未按预计时间送达', missing_parts: '缺少配件', never_arrived: '未收到货',
  no_reason_given: '未说明原因', not_as_described: '与描述不符', not_compatible: '不兼容',
  ordered_wrong_item: '买错商品', quality_unacceptable: '质量不满意', recall: '商品召回',
  switcheroo: '退回商品与原商品不符', unauthorized_purchase: '未经授权购买',
  undeliverable_refused: '拒收无法投递', undeliverable_unknown: '无法投递（原因不明）', unwanted_item: '不想要了',
  'damaged item': '商品损坏', 'defective item': '商品有缺陷', 'different product version': '商品版本不同',
  'inaccurate website desc': '网站描述不准确', 'performance or quality not adequate': '性能或质量不达标',
  'product condition not as expected': '商品状况不如预期', 'wrong item was sent': '发错商品',
};

const beijingTime = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai', dateStyle: 'short', timeStyle: 'medium',
});

const value = (input) => input == null || input === '' ? UNKNOWN : String(input);
const labeled = (labels, code, key = code?.trim().toLowerCase()) =>
  Object.hasOwn(labels, key) ? labels[key] : value(code);
const ratioPercent = (ratio) => Number.isFinite(ratio) ? `${(ratio * 100).toFixed(1)}%` : UNKNOWN;
const percentPoints = (points) => Number.isFinite(points) ? `${Number(points.toFixed(1))}%` : UNKNOWN;
const itemKey = ({ source, sourceKey, textHash }) => JSON.stringify([source, sourceKey, textHash]);
const text = (content) => ({ type: 'text', text: content });
const table = (columns, rows) => ({ type: 'table', columns, rows: rows.map((row) => row.map(value)) });

function dateRange(from, to) {
  if (from && to) return `${from} ~ ${to}`;
  if (from) return `${from} 起`;
  return to ? `截至 ${to}` : UNKNOWN;
}

function cohortRate(coverage) {
  const cohort = coverage?.cohort;
  if (!cohort) return UNKNOWN;
  if (cohort.suppressed === 'orderedUnits') return '下单不足 100 件';
  if (cohort.suppressed === 'matchRate') return coverage.matchRate == null ? '匹配率未知' : '匹配率低于 98%';
  return cohort.suppressed || ratioPercent(cohort.returnRate);
}

function unitPair(numerator, denominator) {
  return `${value(numerator)}/${value(denominator)} 件`;
}

export function buildVocDocument({ report, advice, exportedAt, partial }) {
  const { scope, coverage, selected, europe, amazonHealth } = report;
  const scopes = [{
    label: `仅所选站点 ${scope.market}`, block: selected,
    coverage: coverage.markets.find((row) => row.market === scope.market),
  }];
  if (europe) scopes.push({
    label: `泛欧 ${1 + scope.otherMarkets.length} 站合计（含 ${scope.market}）`,
    block: europe,
    coverage: coverage.europe,
  });
  const tags = new Map(report.tags.map((tag) => [tag.id, tag.name]));
  const tagName = (id) => tags.get(id)?.trim() || '未知标签';
  const items = new Map(report.items.map((item, index) => [itemKey(item.itemRef), { item, number: index + 1 }]));
  const lookup = (ref) => items.get(itemKey(ref));
  const detail = (mention) => `${tagName(mention.partId)} · ${tagName(
    mention.polarity === 'positive' ? mention.praiseId : mention.issueId,
  )}${mention.needsReview ? ' · 待核' : ''}`;
  const pairRow = (pair) => [tagName(pair.partId), tagName(pair.issueId), pair.textCount];

  const times = [
    { label: '导出时间', value: exportedAt == null ? UNKNOWN : `${beijingTime.format(new Date(exportedAt))}（北京时间）` },
    { label: '数据截止', value: scope.asOf ? `${scope.asOf}（北京时间）` : UNKNOWN },
  ];
  for (const { label, coverage: row } of scopes) {
    if (row?.reviewFrom || row?.reviewTo) times.push({ label: `${label}评论期`, value: dateRange(row.reviewFrom, row.reviewTo) });
    if (row?.commentFrom || row?.commentTo) times.push({ label: `${label}留言期`, value: dateRange(row.commentFrom, row.commentTo) });
  }
  const metrics = scopes.map(({ label, block, coverage: row }) => ({
    label: `${label}可用文字`, value: value(block.textCount),
    note: `评论 ${value(row?.reviewTexts)} 条 · 退货留言 ${value(row?.returnComments)} 条`,
  }));
  const findings = scopes.flatMap(({ label, block }) => block.fixFirst.slice(0, 3).map((theme) => ({
    name: `${label} · ${tagName(theme.themeId)}`,
    badge: SEVERITY[theme.maxSeverity] ?? null,
    supporting: [`评论 ${value(theme.reviewCount)} 条 · 退货留言 ${value(theme.commentCount)} 条`],
    opposing: [],
    condition: advice?.[theme.themeId]?.recheck?.trim()
      ? `后续复查：${advice[theme.themeId].recheck.trim()}` : null,
  })));
  const limits = [
    '同 ASIN 同 SKU 按所选站点与泛欧同款分别统计，不合并其他变体。',
    ...scopes.filter(({ block }) => !block.percentAllowed).map(({ label }) => `${label}文字不足 30 条，只报条数不报百分比。`),
    '匹配率低于 98% 或满期下单不足 100 件时，仅列件数不报退货率。',
    '带「待核」标记的提及未计入排行与统计。',
    ...(scopes.some(({ block }) => block.fixFirst.length > 3)
      ? ['一页纸每个口径只列前 3 个问题，全部见完整报告。'] : []),
    '标签改名或合并后，再次导出的内容会变。',
  ];
  const section = (title, blocks, onePage = false) => ({ title, onePage, blocks });
  const scoped = (render) => scopes.flatMap(({ label, block, coverage: row }) =>
    [text(label), ...render(block, row)]);
  const selectedCoverage = scopes[0].coverage;
  const coverageBlocks = [
    table(['口径', '5星', '4星', '3星', '2星', '1星', '全期退货/下单', '满期退货/下单', '退货率'],
      scopes.map(({ label, coverage: row }) => [
        label, row?.starCounts['5'], row?.starCounts['4'], row?.starCounts['3'],
        row?.starCounts['2'], row?.starCounts['1'], unitPair(row?.returnedUnits, row?.orderedUnits),
        unitPair(row?.cohort.returnedUnits, row?.cohort.orderedUnits),
        row?.cohort ? `满 ${value(row.cohort.matureDays)} 天 · ${cohortRate(row)}` : UNKNOWN,
      ])),
    text(`退货-订单匹配（${scope.market}）：${ratioPercent(selectedCoverage?.matchRate)}（${unitPair(selectedCoverage?.matchedUnits, selectedCoverage?.returnedUnits)}）`),
  ];
  if (amazonHealth) coverageBlocks.push(text(
    `亚马逊买家体验快照（仅所选站点 ${scope.market}，平台独立口径）：表现 ${labeled(HEALTH, amazonHealth.health, amazonHealth.health?.trim().toLowerCase().replace(/[\s_]+/g, ''))} · 不良体验率 ${percentPoints(amazonHealth.ncxRate)}（${value(amazonHealth.ncxCount)}/${value(amazonHealth.orderCount)}）`
    + (amazonHealth.orderCount != null && amazonHealth.orderCount < 100 ? '（样本极小）' : '')
    + (amazonHealth.asOf ? ` · ${amazonHealth.asOf}` : ''),
  ));
  const evidenceRow = ({ item, number }) => [
    number, item.market, item.date, item.itemRef.source === 'review'
      ? `${value(item.star)} 星评论` : `退货留言 · ${labeled(REASON, item.reasonCode)}`,
    labeled(STAGE, item.analysis?.stage, item.analysis?.stage), item.analysis?.translationZh, item.text,
  ];
  const evidenceColumns = ['序号', '站点', '日期', '来源', '阶段', '中文翻译', '原文'];
  const priorityBlocks = scoped((block) => block.fixFirst.flatMap((theme) => {
    const saved = advice?.[theme.themeId];
    const evidence = theme.itemRefs.map(lookup).filter((entry) => entry?.item.analysis?.mentions.some(
      (mention) => !mention.needsReview && mention.polarity === 'negative' && mention.themeId === theme.themeId,
    ));
    return [
      text(`${tagName(theme.themeId)} · ${value(SEVERITY[theme.maxSeverity])} · 评论 ${value(theme.reviewCount)} 条 · 退货留言 ${value(theme.commentCount)} 条`),
      table(['涉及站点', '评论', '退货留言'], theme.byMarket.map((row) => [row.market, row.reviewCount, row.commentCount])),
      table(['部位', '细分标签', '条数'], theme.pairs.map(pairRow)),
      text(`归口：${saved?.owner?.trim() || '暂无建议'} · 建议动作：${saved?.action?.trim() || '暂无建议'} · 后续复查：${saved?.recheck?.trim() || '暂无建议'}`),
      table([...evidenceColumns, '证据句'], evidence.map((entry) => [
        ...evidenceRow(entry),
        entry.item.analysis.mentions.filter((mention) => !mention.needsReview
          && mention.polarity === 'negative' && mention.themeId === theme.themeId).map((mention) => mention.quote).join('\n'),
      ])),
    ];
  }));
  const returnBlocks = scoped((block, row) => {
    const markets = block.returns.byMarket;
    const rows = block === selected ? (row ? [row] : []) : coverage.markets;
    return [
      text('分站点退货与文字对比'),
      table(['站点', '下单', '退货', '满期退货率', '满期退货/下单', '留言', '评论', '主要退货原因'], rows.map((market) => [
        market.market, market.orderedUnits, market.returnedUnits, cohortRate(market),
        unitPair(market.cohort.returnedUnits, market.cohort.orderedUnits), market.returnComments, market.reviewTexts,
        markets.find((entry) => entry.market === market.market)?.reasons.slice(0, 2)
          .map(({ code, units }) => `${labeled(REASON, code)} ${value(units)}`).join('、'),
      ])),
      ...markets.flatMap((market) => [
        text(`退货原因排行（${market.market} · ${value(market.returnedUnits)} 件）`),
        table(['退货原因', '件数'], market.reasons.map(({ code, units }) => [labeled(REASON, code), units])),
        text(`退货库存处置（${market.market}）`),
        table(['处置结果', '件数'], market.dispositions.map(({ code, units }) => [labeled(DISPOSITION, code), units])),
      ]),
      text('原因码与留言对不上'),
      table(['序号', '站点', '原因码', '实际留言', '中文翻译', '原文'], block.returns.mismatches.map((mismatch) => {
        const entry = lookup(mismatch.itemRef);
        return [entry?.number, entry?.item.market, labeled(REASON, mismatch.code), mismatch.actualReason,
          entry?.item.analysis?.translationZh, entry?.item.text];
      })),
    ];
  });
  const praiseBlocks = scoped((block) => [
    text('好评集中夸什么'),
    table(['部位', '好评标签', '条数', ...evidenceColumns], block.praise.map((praise) => {
      const entries = praise.itemRefs.map(lookup).filter(Boolean);
      const positive = entries.filter(({ item }) => item.analysis?.sentiment === 'positive');
      const sample = positive.find(({ item }) => !item.analysis.mentions.some(
        (mention) => !mention.needsReview && mention.polarity === 'negative',
      )) ?? positive[0] ?? entries[0];
      return [tagName(praise.partId), tagName(praise.praiseId), praise.textCount,
        ...(sample ? evidenceRow(sample) : evidenceColumns.map(() => UNKNOWN))];
    })),
    text('明确提到的使用场景'),
    table(['场景', '条数', '序号', '中文翻译'], block.scenes.map((scene) => [
      scene.scene, scene.textCount,
      scene.itemRefs.slice(0, 3).map(lookup).filter(Boolean).map(({ number }) => `#${number}`).join('、'),
      scene.itemRefs.length ? lookup(scene.itemRefs[0])?.item.analysis?.translationZh : null,
    ])),
  ]);
  const itemRows = Array.from(items.values(), (entry) => {
    const { analysis, reasonCode } = entry.item;
    const mentions = analysis?.mentions ?? [];
    const counted = mentions.filter((mention) => !mention.needsReview && mention.polarity === 'negative');
    const severity = ['severe', 'moderate', 'minor'].find((level) => counted.some((mention) => mention.severity === level));
    return [
      ...evidenceRow(entry), labeled(SENTIMENT, analysis?.sentiment), analysis?.scenes.join('、'),
      mentions.map(detail).join('、'), SEVERITY[severity],
      mentions.filter((mention) => !mention.needsReview && mention.quote)
        .map((mention) => `${detail(mention)}：${mention.quote}`).join('\n'),
      analysis?.reasonMismatch ? `平台写「${labeled(REASON, reasonCode)}」，实际为「${analysis.reasonMismatch.actualReason}」` : null,
    ];
  });
  const sections = [
    section('1. 这份数据能信几分？', coverageBlocks, true),
    section('2. 先修什么（问题优先级）', priorityBlocks),
    section('3. 部位口碑分布（差评与好评）', scoped((block) => [
      table(['部位', '差评', '好评'], block.partReputation.map((row) => [tagName(row.partId), row.issueTexts, row.praiseTexts])),
    ])),
    section('4. 退货分析与原因码核对', returnBlocks),
    section('5. 故障发生时机与月度趋势', scoped((block) => [
      text('严重问题发生阶段'),
      table(['阶段', '严重问题条数'], block.timing.stages.map((row) => [labeled(STAGE, row.stage, row.stage), row.severeTexts])),
      text('月度文字分布'),
      table(['月份', '高星评论', '低星评论', '退货留言'],
        block.timing.months.map((row) => [row.month, row.highStarReviews, row.lowStarReviews, row.returnComments])),
    ])),
    section('6. 买家认可什么与使用场景', praiseBlocks),
    section('7. 好评里藏着的问题', scoped((block) => [
      table(['序号', '站点', '星级', '点出的问题', '原文证据', '中文翻译'], block.hiddenInGoodReviews.map((hidden) => {
        const entry = lookup(hidden.itemRef);
        const mentions = hidden.mentionIndexes.map((index) => entry?.item.analysis?.mentions[index])
          .filter((mention) => mention && !mention.needsReview);
        return [entry?.number, entry?.item.market, hidden.star, mentions.map(detail).join('、'),
          mentions.map((mention) => mention.quote).filter(Boolean).join('\n'), entry?.item.analysis?.translationZh];
      })),
    ])),
    section('8. 逐条明细（全部原声）', [
      table([...evidenceColumns, '情感', '场景', '标签（部位 · 标签）', '严重度', '证据句', '原因码核对'], itemRows),
    ]),
    section('9. 标签库预览', scoped((block) => {
      const pairs = new Map();
      for (const theme of block.fixFirst) {
        for (const pair of theme.pairs) {
          const key = JSON.stringify([pair.partId, pair.issueId]);
          if (!pairs.has(key)) pairs.set(key, pair);
        }
      }
      return [
        text('负面标签'),
        table(['部位', '标签', '条数'], Array.from(pairs.values(), pairRow)),
        text('正面标签'),
        table(['部位', '标签', '条数'], block.praise.map((row) => [tagName(row.partId), tagName(row.praiseId), row.textCount])),
      ];
    })),
  ];
  const otherMarkets = scope.otherMarkets.length ? ` · 泛欧其余站点 ${scope.otherMarkets.join('、')}` : '';
  let conclusion = null;
  if (partial) {
    const { analyzed, remaining, adviceAnalyzed = analyzed } = partial;
    conclusion = `部分报告：已分析 ${analyzed} 条，未分析 ${remaining} 条，结论可能不全。`;
    if (adviceAnalyzed !== analyzed) conclusion += `\n改进建议基于生成时的 ${adviceAnalyzed} 条，尚未更新。`;
  }
  return {
    title: value(scope.title),
    scope: `ASIN ${value(scope.asin)} · SKU ${value(scope.sku)} · 所选站点 ${value(scope.market)}${otherMarkets} · 分析范围 ${dateRange(scope.from, scope.to)}`,
    times, conclusion, metrics, findings, sections, limits,
  };
}
