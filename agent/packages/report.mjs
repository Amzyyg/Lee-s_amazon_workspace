import { packageSourceFields, validateManifest } from './schema.mjs';

const rowLimit = 200;
const rowBytesLimit = 224 * 1024;
const emptyEvidence = '所选范围没有可用于报告的实际数据。';
const clipped = '数据已截断，仅展示当前可读取的范围。';
const unknownValues = '所选字段存在未知值。';
const coverageUnknown = '数据覆盖范围未知。';
const staleSnapshot = '本次读取的快照早于昨天';
const currentSnapshots = new Set(['inventory_aging', 'domestic_inventory_skus', 'after_sales_buyer_voice']);
const bucketLabels = new Map([
  ['age0To30', '0 至 30 天'], ['age31To60', '31 至 60 天'], ['age61To90', '61 至 90 天'],
  ['age91To180', '91 至 180 天'], ['ageOver180', '超过 180 天'],
]);
const units = new Map([
  ['count', '计数'], ['money', '原币'], ['ratio', '比值'], ['days', '天'],
  ['by-row unit', '原单位'], ['percentage points', '百分点'], ['reported percent', '百分比'],
]);
const credential = /(?:yfn_admin_session|x-yfn-local-key|\b(?:bearer|password|passcode|secret|api[-_ ]?key|private[-_ ]?key)\b|(?:\b(?:sk|ghp|github_pat)[-_][a-z0-9_-]{16,}|AKIA[A-Z0-9]{16}|eyJ[a-z0-9_-]{12,}|[0-9a-f]{48,}|[a-z0-9_-]{64,}))/i;
const unsafeText = /[<>\p{Cc}\p{Cf}]|(?:https?|file|javascript|data|mailto)\s*:|www\./iu;
const scopeId = /^[A-F0-9]{64}$/;
const decimalPattern = /^-?\d{1,38}(?:\.\d{1,32})?$/;
const datePattern = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,7})?(?:Z|[+-]\d{2}:\d{2}))?$/;

export function safeText(value, secrets = [], allowScope = false) {
  if (typeof value !== 'string' || value.length > 200 || !value.trim() || unsafeText.test(value) ||
      secrets.some(secret => secret && value.includes(secret))) return null;
  return (allowScope && scopeId.test(value)) || !credential.test(value) ? value : null;
}

export function sourceTime(value) {
  if (typeof value !== 'string' || !datePattern.test(value) || !Number.isFinite(Date.parse(value))) return null;
  const day = value.slice(0, 10);
  return new Date(day).toISOString().slice(0, 10) === day ? value : null;
}

export function isDailyCurrentSnapshot({ id, version }) {
  return version === 1 && currentSnapshots.has(id);
}

function olderThanYesterday(asOf, fetchedAt) {
  const shanghaiDay = value => Math.floor((Date.parse(value) + 8 * 3600000) / 86400000);
  return shanghaiDay(asOf) < shanghaiDay(fetchedAt) - 1;
}

function own(value, key) {
  return value !== null && typeof value === 'object' && Object.hasOwn(value, key) ? value[key] : undefined;
}

function readPath(value, path) {
  return path.split('.').reduce(own, value);
}

function parseField(field) {
  const [collection, path] = field.split('[].');
  return path === undefined ? { path: collection, collection: null } : { path, collection };
}

function decimal(value) {
  const text = Number.isSafeInteger(value) ? String(value) : value;
  if (typeof text !== 'string' || !decimalPattern.test(text)) return null;
  const [whole, fraction = ''] = text.split('.');
  return { integer: BigInt(whole + fraction), scale: fraction.length };
}

function scaled(value, scale) {
  return value.integer * 10n ** BigInt(scale - value.scale);
}

function exactText(integer, scale) {
  if (!scale) return integer.toString();
  const sign = integer < 0n ? '-' : '';
  const digits = (integer < 0n ? -integer : integer).toString().padStart(scale + 1, '0');
  const fraction = digits.slice(-scale).replace(/0+$/, '');
  return sign + digits.slice(0, -scale) + (fraction ? '.' + fraction : '');
}

function compareCells(left, right) {
  const a = decimal(left);
  const b = decimal(right);
  if (!a || !b) return String(left).localeCompare(String(right), 'zh-CN');
  const scale = Math.max(a.scale, b.scale);
  const difference = scaled(a, scale) - scaled(b, scale);
  return difference < 0n ? -1 : difference > 0n ? 1 : 0;
}

function ratio(numerator, denominator) {
  const factor = 1000000n;
  let rounded = numerator * factor / denominator;
  const remainder = numerator * factor % denominator;
  if (remainder * 2n > denominator || remainder * 2n === denominator && rounded % 2n !== 0n) rounded++;
  return exactText(rounded, 6);
}

function scopeText(value, secrets) {
  return typeof value === 'string' && scopeId.test(value) ? safeText(value, secrets, true) : null;
}

function cellValue(field, value, row, dataset, secrets) {
  if (dataset.id === 'inventory_aging' && dataset.version === 1) {
    if (field.id === 'buckets[].key') return bucketLabels.get(value) ?? null;
    if (field.id === 'buckets[].maxDays' && value === null && own(row, 'key') === 'ageOver180') return '无上限';
  }
  if (value === null || value === undefined) return null;
  if (field.unit) {
    if (!decimal(value)) return null;
    return typeof value === 'number' ? value : safeText(value, secrets);
  }
  if (field.id === 'rows[].scopeId') return scopeText(value, secrets);
  if (typeof value === 'boolean' || Number.isSafeInteger(value)) return value;
  return safeText(value, secrets);
}

function metadata(field, aliases, fields) {
  return aliases.get(field) ?? fields.get(field);
}

function columnTitle(block, index, field, data, secrets) {
  const title = block.labels?.[index] ?? field?.meaning ?? '序号';
  const unit = field?.unit;
  if (!unit) return title;
  const currency = safeText(own(data, 'currency'), secrets);
  const label = unit === 'money' && /^[A-Z]{3}$/.test(currency ?? '') ? currency : units.get(unit);
  return label && !title.includes(label) ? title + '（' + label + '）' : title;
}

function usableOrderPeriod(period) {
  const { start, end, calendarDays } = period ?? {};
  return sourceTime(start)?.length === 10 && sourceTime(end)?.length === 10 &&
    start <= end && Number.isSafeInteger(calendarDays) && calendarDays > 0;
}

function extract(step, data, secrets) {
  const fields = new Map(packageSourceFields(step.dataset.id, step.dataset.version)
    .map(field => [field.id, { ...field, ...parseField(field.id) }]));
  const scalar = new Map();
  const groups = new Map();
  const periods = step.dataset.id === 'order_time' && step.dataset.version === 1 ? {
    current: usableOrderPeriod(readPath(data, 'current.period')),
    comparison: usableOrderPeriod(readPath(data, 'comparison.period')),
  } : null;
  const missingPeriods = new Set();
  let truncated = own(data, 'truncated') === true;
  for (const id of step.fields) {
    const field = fields.get(id);
    const { collection, path } = field;
    const period = periods && /^(?:sites\[\]\.)?(current|comparison)\.(?!period\.)/.exec(id)?.[1];
    const unobserved = period && !periods[period];
    if (unobserved) missingPeriods.add(period);
    if (!collection) {
      scalar.set(id, unobserved ? null : cellValue(field, readPath(data, path), data, step.dataset, secrets));
      continue;
    }
    if (!groups.has(collection)) {
      const source = readPath(data, collection);
      if (Array.isArray(source) && source.length > rowLimit) truncated = true;
      const rows = Array.isArray(source) ? source.slice(0, rowLimit) : [];
      groups.set(collection, rows.map((raw, index) => ({ index, raw, values: new Map() })));
    }
    for (const row of groups.get(collection)) {
      row.values.set(id, unobserved ? null : cellValue(field, readPath(row.raw, path), row.raw, step.dataset, secrets));
    }
  }
  return { fields, scalar, groups, aliases: new Map(), truncated, missingPeriods };
}

function subtract(current, previous, data, truncated) {
  if (truncated || own(data, 'completeness') === 'unavailable') return null;
  const now = readPath(data, 'current.period');
  const prior = readPath(data, 'comparison.period');
  if (!usableOrderPeriod(now) || !usableOrderPeriod(prior) || now.calendarDays !== prior.calendarDays) return null;
  const a = decimal(current);
  const b = decimal(previous);
  if (!a || !b) return null;
  const scale = Math.max(a.scale, b.scale);
  return exactText(scaled(a, scale) - scaled(b, scale), scale);
}

function shares(rows, field, collection, data, truncated) {
  const expected = collection === 'current.byHour' ? 24 : 7;
  const values = rows.map(row => decimal(row.values.get(field)));
  if (truncated || rows.length !== expected || ['partial', 'unavailable'].includes(own(data, 'completeness')) ||
      values.some(value => !value || value.integer < 0n)) return rows.map(() => null);
  const scale = Math.max(...values.map(value => value.scale));
  const numerators = values.map(value => scaled(value, scale));
  const total = numerators.reduce((sum, value) => sum + value, 0n);
  return total > 0n ? numerators.map(value => ratio(value, total)) : rows.map(() => null);
}

function sortRows(rows, field, direction, numeric) {
  return rows.toSorted((a, b) => {
    const left = a.values.get(field);
    const right = b.values.get(field);
    if (left === null || right === null) return Number(left === null) - Number(right === null);
    const compare = numeric ? compareCells(left, right) : String(left).localeCompare(String(right), 'zh-CN');
    return direction === 'desc' ? -compare : compare;
  });
}

function applyTransforms(step, data, selected) {
  const { fields, scalar, groups, aliases, truncated } = selected;
  for (const transform of step.transforms ?? []) {
    const { op, field, as } = transform;
    const definition = metadata(field, aliases, fields);
    const collection = op === 'topN' ? groups.keys().next().value : definition?.collection;
    const rows = groups.get(collection);
    switch (op) {
      case 'compare': {
        const { current, previous } = transform;
        const value = subtract(scalar.get(current), scalar.get(previous), data, truncated);
        aliases.set(as, { collection: null, unit: 'count', meaning: '同期差值' });
        scalar.set(as, value);
        break;
      }
      case 'share': {
        const values = shares(rows, field, collection, data, truncated);
        aliases.set(as, { collection, unit: 'ratio', meaning: '占比' });
        rows.forEach((row, index) => row.values.set(as, values[index]));
        break;
      }
      case 'filter':
        groups.set(collection, rows.filter(row => {
          const value = row.values.get(field);
          if (definition.unit && decimal(value) && decimal(transform.eq)) return compareCells(value, transform.eq) === 0;
          return value === transform.eq;
        }));
        break;
      case 'sort':
        groups.set(collection, sortRows(rows, field, transform.direction, Boolean(definition.unit)));
        break;
      case 'topN':
        groups.set(collection, rows.slice(0, transform.n));
        break;
    }
  }
}

function addGaps(data, truncated, expected, asOf) {
  const gaps = [];
  if (!expected) return ['读取数据失败。'];
  if (truncated) gaps.push(clipped);
  if (!asOf) gaps.push('来源日期未知。');
  const completeness = own(data, 'completeness');
  if (completeness === 'unavailable') gaps.push('来源数据不可用。');
  if (completeness === 'empty') gaps.push(emptyEvidence);
  if (completeness === 'partial' || completeness === undefined && own(data, 'missingEvidence') === true) {
    gaps.push('来源返回的数据存在缺口。');
  }
  if (readPath(data, 'coverage.state') === 'unknown') gaps.push(coverageUnknown);
  if (completeness === 'delayed' || readPath(data, 'coverage.state') === 'delayed' ||
      Array.isArray(data?.coverage) && data.coverage.slice(0, 366).some(day => own(day, 'status') === 'absent')) {
    gaps.push('部分日期尚无发布记录。');
  }
  return gaps;
}

function renderBlock(block, prepared, secrets) {
  const { step, data, selected, status } = prepared;
  const { fields, aliases, scalar, groups, truncated } = selected;
  const definitions = block.fields.map(field => metadata(field, aliases, fields));
  const collection = definitions.find(definition => definition?.collection)?.collection;
  const columns = definitions.map((definition, index) => columnTitle(block, index, definition, data, secrets));
  const rows = collection ? groups.get(collection).map(row =>
    block.fields.map(field => field === '$index' ? row.index : row.values.get(field) ?? null)) :
    [block.fields.map(field => scalar.get(field) ?? null)];
  const gaps = [...status.gaps];
  if (!rows.length) gaps.push('所选范围没有可显示的行。');
  if (rows.some(row => row.some(value => value === null))) gaps.push(unknownValues);
  return {
    type: block.type, title: block.title, stepId: step.id, dataset: step.dataset,
    asOf: status.asOf, fetchedAt: status.fetchedAt, truncated, gaps, columns, rows,
  };
}

function safeList(values, secrets) {
  if (!Array.isArray(values)) return [];
  return [...new Set(values.slice(0, 24).map(value => safeText(value, secrets)).filter(Boolean))];
}

/** Project a rendered Report to the wire fields before storage. */
export function safeReport(report, manifest, secrets = []) {
  if (!report || !Array.isArray(report.blocks) || report.blocks.length !== manifest.blocks.length) return null;
  let bytes = rowBytesLimit;
  const blocks = [];
  for (const [index, declared] of manifest.blocks.entries()) {
    const raw = report.blocks[index];
    if (!raw || raw.stepId !== declared.stepId || raw.type !== declared.type || raw.title !== declared.title) return null;
    const { dataset } = manifest.steps.find(step => step.id === declared.stepId);
    const columns = declared.fields.map((field, column) =>
      safeText(raw.columns?.[column], secrets) ?? declared.labels?.[column] ?? field);
    const sourceRows = Array.isArray(raw.rows) ? raw.rows : [];
    const rows = [];
    let truncated = raw.truncated === true || sourceRows.length > rowLimit;
    for (const source of sourceRows.slice(0, rowLimit)) {
      if (!Array.isArray(source)) continue;
      const row = declared.fields.map((field, column) => {
        const value = source[column];
        if (field === 'rows[].scopeId') return scopeText(value, secrets);
        if (typeof value === 'boolean' || Number.isSafeInteger(value)) return value;
        return safeText(value, secrets);
      });
      bytes -= Buffer.byteLength(JSON.stringify(row));
      if (bytes < 0) {
        truncated = true;
        break;
      }
      rows.push(row);
    }
    const gaps = safeList(raw.gaps, secrets);
    if (truncated && !gaps.includes(clipped)) gaps.push(clipped);
    if (rows.some(row => row.some(value => value === null)) && !gaps.includes(unknownValues)) gaps.push(unknownValues);
    blocks.push({
      type: declared.type, title: declared.title, stepId: declared.stepId, dataset,
      asOf: sourceTime(raw.asOf), fetchedAt: sourceTime(raw.fetchedAt), truncated, gaps, columns, rows,
    });
  }
  return { title: manifest.title, blocks, limits: safeList(report.limits, secrets) };
}

function evidenceField(field) {
  if (field === '$index' || /^(?:asOf|lastPublishedAt|count|total|rowCount|page|pageSize)$/.test(field)) return false;
  if (/(?:^|\.)(?:period|coverage|quality|query|queryEcho|sourceCoverage)(?:\[\])?(?:\.|$)/.test(field) ||
      /\.(?:snapshotDay|status|publishedAt|minDays|maxDays|missingRows|knownValue)$/.test(field)) return false;
  return field !== 'buckets[].key';
}

function evidenceValue(field, value) {
  return evidenceField(field) && (decimal(value) !== null ||
    /^rows\[\]\.(?:scopeId|(?:identity\.)?(?:sku|msku|asin|fnsku))$/.test(field) && typeof value === 'string');
}

function blockHasEvidence(block, declared) {
  if (!declared || block.gaps.includes(emptyEvidence) || block.gaps.includes('来源数据不可用。')) return false;
  const chart = block.type === 'line' || block.type === 'bar';
  const columns = chart ? [1] : declared.fields.map((_, column) => column);
  return block.rows.some(row => (!chart || row[0] !== null) &&
    columns.some(column => evidenceValue(declared.fields[column], row[column])));
}

export function reportHasEvidence(manifest, report) {
  return Boolean(report?.blocks.some((block, index) => blockHasEvidence(block, manifest.blocks[index])));
}

function selectedHasEvidence(selected) {
  const hasValue = values => [...values].some(([field, value]) => evidenceValue(field, value));
  return hasValue(selected.scalar) ||
    [...selected.groups.values()].some(rows => rows.some(row => hasValue(row.values)));
}

/**
 * Render readDataset results keyed by manifest step ID. Missing results or
 * entries with an error become failed steps without exposing backend errors.
 * The returned patch is suitable for createPackageStore.updateRun.
 */
export function buildPackageReport(manifest, observations, { secrets = [] } = {}) {
  validateManifest(manifest);
  const prepared = new Map();
  const sources = [];
  for (const step of manifest.steps) {
    const result = own(observations, step.id);
    const expected = result?.dataset?.id === step.dataset.id &&
      result.dataset.version === step.dataset.version && result.data !== null && typeof result.data === 'object';
    const data = expected ? result.data : undefined;
    const scopedDate = step.dataset.id === 'sales' && step.dataset.version === 2
      ? readPath(data, 'sourceCoverage.asOf') : null;
    const asOf = sourceTime(own(data, 'asOf')) ?? sourceTime(scopedDate);
    const fetchedAt = expected ? sourceTime(result.fetchedAt) : null;
    const selected = extract(step, data, secrets);
    applyTransforms(step, data, selected);
    const gaps = addGaps(data, selected.truncated, expected, asOf);
    const unavailable = !expected || own(data, 'completeness') === 'unavailable';
    if (!unavailable && selected.missingPeriods.has('current')) gaps.push('当前时段没有可用的出单日期。');
    if (!unavailable && selected.missingPeriods.has('comparison')) gaps.push('对比时段没有可用的出单日期。');
    const stale = !unavailable && isDailyCurrentSnapshot(step.dataset) &&
      asOf !== null && fetchedAt !== null && olderThanYesterday(asOf, fetchedAt);
    if (stale) gaps.push(staleSnapshot);
    const status = { id: step.id, state: unavailable ? 'failed' : 'done', asOf, fetchedAt,
      truncated: selected.truncated, error: unavailable ? '未能读取该步骤的数据。' : null, gaps };
    const delayed = stale || gaps.includes('部分日期尚无发布记录。');
    sources.push({ ...step.dataset, asOf, availability: unavailable ? 'unavailable' : delayed ? 'delayed' : 'observed' });
    prepared.set(step.id, { step, data, selected, status });
  }
  const blocks = manifest.blocks.map(block => renderBlock(block, prepared.get(block.stepId), secrets));
  const gaps = [...new Set([...prepared.values()].flatMap(({ status }) => status.gaps).concat(
    blocks.flatMap(block => block.gaps)))];
  const report = safeReport({ blocks, limits: gaps }, manifest, secrets);
  const reportedSteps = new Set(manifest.blocks.map(block => block.stepId));
  const evidencedSteps = new Set(report.blocks.flatMap((block, index) =>
    blockHasEvidence(block, manifest.blocks[index]) ? [block.stepId] : []));
  const evidence = evidencedSteps.size > 0;
  const steps = [...prepared.values()].map(({ status: { gaps, ...step }, selected }) => {
    const usable = reportedSteps.has(step.id) ? evidencedSteps.has(step.id) :
      !gaps.includes(emptyEvidence) && selectedHasEvidence(selected);
    return step.state !== 'done' || usable ? step : { ...step, state: 'failed', error: emptyEvidence };
  });
  if (!evidence && !report.limits.includes(emptyEvidence)) report.limits.push(emptyEvidence);
  const partial = steps.some(step => step.state === 'failed') ||
    report.blocks.some(block => block.truncated || block.gaps.some(gap => gap !== staleSnapshot)) ||
    gaps.some(gap => gap !== staleSnapshot);
  return {
    state: evidence ? partial ? 'partial' : 'done' : 'failed', report, steps, sources,
    gaps: report.limits, error: evidence ? null : emptyEvidence,
  };
}
