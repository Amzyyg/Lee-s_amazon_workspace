import { shape, text, fail } from './asset-common.mjs';
const own = (v, k) => v != null && typeof v === 'object' && Object.hasOwn(v, k);
const check = (status, reason) => ({ status, reason });
const unknown = reason => check('notRecorded', reason);
const invalid = reason => check('invalid', reason);
const valid = reason => check('valid', reason);
const identityKeys = ['sourceAccount', 'marketId', 'asin', 'adType', 'campaignId', 'adGroupId', 'targetFamily', 'targetId', 'keywordId'];
const units = { units: 'count', orders: 'count', adOrders: 'count', clicks: 'count', impressions: 'count', refunds: 'count', returns: 'count', sales: 'money', actualSales: 'money', netProfit: 'money', adSpend: 'money', adSales: 'money', refundAmount: 'money' };
const reviewFields = { spend: ['adSpend', 'yesterday'], spend7: ['adSpend', 'd7'], clicks: ['clicks', 'yesterday'], clicks7: ['clicks', 'd7'], clicks14: ['clicks', 'd14'], orders: ['adOrders', 'yesterday'], orders7: ['adOrders', 'd7'], orders14: ['adOrders', 'd14'], impressions: ['impressions', 'yesterday'] };
const reviewTables = ['budget', 'targets', 'search-terms'];
const snapshots = ['fba_current', 'fba_distribution', 'inventory_aging', 'domestic_query', 'domestic_skus'];
export function validateClaim(claim) {
  if (claim === undefined) return undefined;
  shape(claim, ['identity', 'period', 'currency', 'extent', 'attribution', 'measure']);
  if (claim.identity !== undefined) { shape(claim.identity, identityKeys); for (const value of Object.values(claim.identity)) text(value, 160); }
  if (claim.period !== undefined) { shape(claim.period, ['start', 'end']); for (const value of Object.values(claim.period)) if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) fail('invalidInput', '声明窗口日期无效。', 400); if (!claim.period.start || !claim.period.end || claim.period.start > claim.period.end) fail('invalidInput', '声明需完整有序窗口。', 400); }
  if (claim.currency !== undefined && !/^[A-Z]{3}$/.test(claim.currency)) fail('invalidInput', '声明币种需明确三位代码，不能用original冒充实际币种。', 400);
  for (const [key, choices] of [['extent', ['row', 'all']], ['attribution', ['exclusiveAsin', 'shared']], ['measure', ['period', 'currentSnapshot']]]) if (claim[key] !== undefined && !choices.includes(claim[key])) fail('invalidInput', '结论口径声明无效。', 400);
  return structuredClone(claim);
}
export function locateEvidence(data, locator, reference) {
  if (!locator) return { validation: unknown('未提供行/字段定位；来源存在不等于结论已核查。') };
  const tableId = locator.tableId; let value, table = null;
  if (typeof tableId === 'string' && tableId.startsWith('tables:')) {
    const id = tableId.slice(7); if (!reviewTables.includes(id) || !reference.operation?.startsWith('review_')) return { validation: invalid('复盘表未列入固定定位目录。') };
    const tables = data.tables?.filter(row => row.id === id); if (tables?.length !== 1) return { validation: invalid('保存的复盘表不存在或不唯一。') }; table = tables[0]; value = table.rows;
  } else if (['rows', 'children', 'totals', 'summary', 'identity', 'queryEcho', 'performance'].includes(tableId)) value = data?.[tableId];
  else return { validation: invalid('只允许固定保存结构，不执行路径表达式。') };
  let row = value;
  if (Array.isArray(value)) {
    const matches = tableId === 'totals' && locator.currency ? value.filter(item => item.currency === locator.currency) : locator.rowKey ? value.filter(item => item?.rowKey === locator.rowKey || item?.identity?.key === locator.rowKey || table && item?.key === locator.rowKey) : [];
    if (matches.length !== 1) return { validation: invalid('精确行身份/币种不存在或不唯一，不能猜第一行。') }; row = matches[0];
  } else if (locator.rowKey !== undefined) return { validation: invalid('非行表不接受rowKey。') };
  if (!row || typeof row !== 'object') return { validation: invalid('请求的结构未在保存投影中。') };
  let target = row, window = null, metric = locator.field, coverage = row.coverage ?? data.coverage, provenance = data.source ?? reference.source ?? null;
  if (locator.section) { if (!['metrics', 'values', 'identity'].includes(locator.section) || !own(target, locator.section)) return { validation: invalid('固定分区不存在。') }; target = target[locator.section]; }
  if (locator.window) {
    if (!['d7', 'd14', 'd30', 'yesterday', 'previousDay', 'previousWeekSameDay', 'recent7', 'previous7', 'earlier16', 'trend30'].includes(locator.window) || !target?.[locator.window]?.window || !target[locator.window].metrics) return { validation: invalid('此固定窗口未在保存响应中。') };
    window = target[locator.window].window; target = target[locator.window].metrics; coverage = target.coverage; provenance = target.provenance ?? provenance;
  }
  if (!locator.field || !own(target, locator.field)) return { validation: invalid('字段未在已存投影中，不补邻日/当前值。') };
  let output = target[locator.field]; if (output && typeof output === 'object' && own(output, 'value')) output = output.state === 'present' ? output.value : null;
  if (table && locator.section === 'values' && reviewFields[locator.field]) { const mapped = reviewFields[locator.field]; metric = mapped[0]; window = data.windows?.[mapped[1]]; coverage = { state: row.values?.[mapped[1] === 'd7' ? 'coverage7' : mapped[1] === 'd14' ? 'coverage14' : 'coverage'] }; provenance = table.grain; }
  if (!window && data.queryEcho?.startDate && data.queryEcho?.endDate) window = { start: data.queryEcho.startDate, end: data.queryEcho.endDate };
  const identity = { ...Object.fromEntries(identityKeys.filter(k => reference.scope?.[k] != null).map(k => [k, reference.scope[k]])), ...Object.fromEntries(identityKeys.filter(k => data.queryEcho?.[k] != null && data.queryEcho[k] !== 'all').map(k => [k, data.queryEcho[k]])), ...(row.identity ?? {}) };
  let currency = row.currency ?? row.identity?.currency ?? (typeof data.currency === 'string' ? data.currency : null);
  const applied = data.conversion?.applied; if (units[metric] === 'money' && ['USD', 'EUR', 'GBP', 'CNY'].includes(applied)) currency = applied;
  const missing = coverage?.missingDates; const coverageState = coverage?.state ?? (Array.isArray(missing) && coverage.expectedDays != null ? missing.length ? 'partial' : 'complete' : data.completeness ?? null);
  const path = table ? 'tables' : tableId, truncatedPaths = reference.projection?.truncatedPaths ?? [], clipped = truncatedPaths.some(p => p === path || p.startsWith(path + '.') || p.startsWith(path + '['));
  const rowPartial = reference.truncated || reference.projection?.partial || data.hasMore === true || data.truncated === true || Number.isSafeInteger(data.total) && Number.isSafeInteger(data.count) && data.total > data.count;
  const extentComplete = tableId === 'totals' ? !clipped : !rowPartial && !clipped;
  const measure = snapshots.includes(reference.operation) || reference.toolName === 'business_inventory' ? 'currentSnapshot' : window ? 'period' : null;
  const scopeQuery = Object.fromEntries(Object.entries(reference.query ?? {}).filter(([key]) => !['startDate', 'endDate', 'page', 'pageSize', 'sort', 'sortField', 'sortDirection'].includes(key)).sort(([a],[b]) => a.localeCompare(b)));
  const sourceIdentity = Object.fromEntries(Object.entries(identity).sort(([a],[b]) => a.localeCompare(b)));
  return { validation: { ...valid('仅确认已存字段定位；分项口径另见checks，因果未认证。'), value: structuredClone(output) }, meta: { identity, window: window ?? null, currency: /^[A-Z]{3}$/.test(currency ?? '') ? currency : null, coverage: coverageState, extentComplete, aggregate: tableId === 'totals' || tableId === 'summary' && !Array.isArray(value), tableId, metric, unit: units[metric] ?? table?.columns?.find(c => c.key === locator.field)?.unit ?? null, provenance, measure, association: row.association?.status ?? row.identity?.association ?? null, sourceKey: JSON.stringify([reference.operation ?? reference.toolName, provenance, sourceIdentity, metric, locator.section ?? '', tableId, scopeQuery]) } };
}
export function checkClaim(claim, meta) {
  const result = Object.fromEntries(['identity', 'period', 'currency', 'extent', 'attribution', 'measure'].map(key => [key, unknown('未声明该口径或来源未记录。')]));
  if (!claim || !meta) return result;
  if (claim.identity && Object.keys(claim.identity).length) { const pairs = Object.entries(claim.identity); result.identity = pairs.some(([k,v]) => meta.identity[k] != null && meta.identity[k] !== v) ? invalid('声明身份与保存来源不同。') : pairs.every(([k,v]) => meta.identity[k] === v) ? valid('声明身份精确一致。') : unknown('保存来源缺部分声明身份，不按名称猜测。'); }
  if (claim.period) result.period = meta.measure === 'currentSnapshot' ? invalid('当前快照不能冒充声明的历史业务窗口。') : !meta.window ? unknown('来源未记录完整业务窗口。') : claim.period.start === meta.window.start && claim.period.end === meta.window.end ? valid('业务起止与声明一致。') : invalid('业务起止与声明不一致，未用读取时间替代。');
  if (claim.currency) result.currency = !meta.currency ? unknown('实际币种未知；请求币种不能代替换算结果。') : claim.currency === meta.currency ? valid('实际币种一致。') : invalid('币种不同，不跨币种计算。');
  if (claim.extent) result.extent = claim.extent === 'row' ? valid('仅对保存行作声明，不冒充全量。') : !meta.aggregate ? invalid('单行不是后台全范围汇总，不能声明全量。') : !meta.extentComplete ? invalid('分页/投影不全，不能声明全量。') : meta.coverage === 'complete' ? valid('保存的后台汇总与覆盖标识完整。') : meta.coverage ? invalid('来源覆盖不完整，不能声明完整全量。') : unknown('覆盖未记录，不能认证全量。');
  if (claim.attribution) result.attribution = !meta.association ? unknown('ASIN归属未记录。') : claim.attribution === 'exclusiveAsin' ? meta.association === 'exclusive' ? valid('来源明确独占归属。') : invalid('共享或未确认归属，不能宣称单ASIN独占。') : meta.association === 'mixed' ? valid('来源明确共享归属。') : invalid('来源未标为共享归属。');
  if (claim.measure) result.measure = !meta.measure ? unknown('快照/期间口径未记录。') : claim.measure === meta.measure ? valid('来源快照/期间类型一致。') : invalid('当前快照与历史期间口径不同。');
  return result;
}
function decimal(value) { if (typeof value !== 'string' || !/^-?\d{1,40}(?:\.\d{1,18})?$/.test(value)) return null; const negative = value.startsWith('-'), parts = value.replace(/^-/, '').split('.'); return { value: BigInt(parts.join('')) * (negative ? -1n : 1n), scale: parts[1]?.length ?? 0 }; }
function difference(a,b) { const scale = Math.max(a.scale,b.scale), value = a.value * 10n ** BigInt(scale-a.scale) - b.value * 10n ** BigInt(scale-b.scale), sign = value < 0 ? '-' : '', digits = (value < 0 ? -value : value).toString().padStart(scale+1,'0'); const raw = scale ? digits.slice(0,-scale)+'.'+digits.slice(-scale) : digits; return sign + raw.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/,''); }
export function checkDerivation(raw, citations, metas) {
  if (raw === undefined) return undefined;
  shape(raw, ['ruleId', 'inputs', 'output']);
  if (raw.ruleId !== 'decimalDifference' || !Array.isArray(raw.inputs) || raw.inputs.length !== 2 || raw.inputs.some(i => !Number.isSafeInteger(i) || i < 0 || i >= citations.length) || raw.inputs[0] === raw.inputs[1] || raw.output !== null && !decimal(raw.output)) fail('invalidInput', '只支持两份引用的固定十进制差值，输入及输出格式须有效。', 400);
  const [a,b] = raw.inputs.map(i => metas[i]), values = raw.inputs.map(i => decimal(citations[i].validation.value)); let validation, computed = null;
  if (!a || !b || values.some(v => v === null)) validation = unknown('输入未定位为已存精确十进制数，缺数不计算。');
  else if (a.sourceKey !== b.sourceKey || !['money', 'count'].includes(a.unit) || a.unit !== b.unit) validation = invalid('来源/身份/指标/单位不同或不是受支持的金额/数量，不计算差值。');
  else if (a.unit === 'money' && (!a.currency || !b.currency)) validation = unknown('金额实际币种未知，不计算。');
  else if (a.unit === 'money' && a.currency !== b.currency) validation = invalid('金额实际币种不同，不计算。');
  else if (!a.window || !b.window) validation = unknown('输入没有完整业务窗口，不计算。');
  else if ((Date.parse(a.window.end)-Date.parse(a.window.start)) !== (Date.parse(b.window.end)-Date.parse(b.window.start)) || !(a.window.start > b.window.end || b.window.start > a.window.end)) validation = invalid('差值要求等长且不重叠窗口。');
  else if (!a.extentComplete || !b.extentComplete) validation = invalid('行列表或汇总投影不完整，未将部分数据作为完整差值。');
  else if (a.coverage !== 'complete' || b.coverage !== 'complete') validation = unknown('窗口覆盖未完整，不用已知小计作完整差值。');
  else if (raw.inputs.some(i => Object.values(citations[i].checks ?? {}).some(c => c.status === 'invalid'))) validation = invalid('输入有明确口径冲突，不计算。');
  else { computed = difference(...values); const expected = decimal(raw.output), scale = Math.max(...values.map(v => v.scale), expected?.scale ?? 0), scaled = v => v.value * 10n ** BigInt(scale-v.scale); validation = expected === null ? unknown('已计算固定差值，候选未给待核对值。') : scaled(values[0])-scaled(values[1]) === scaled(expected) ? valid('固定十进制差值一致；不证明解释或因果。') : invalid('候选差值与保存数据不符。'); }
  return { ...structuredClone(raw), computed, validation };
}
