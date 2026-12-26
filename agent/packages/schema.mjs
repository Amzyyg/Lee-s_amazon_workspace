import { Check } from 'typebox/value';
import { listDatasets } from '../catalog.mjs';

/**
 * Package authors use the frozen Manifest shape. A parameter is a catalog
 * literal (scalar, scalar list, or flat catalog object) or exactly { input }.
 * Bindings can replace a whole scalar parameter. All inputs are required
 * unless a default is declared. Enum options use one scalar type.
 */
const manifestBytes = 15 * 1024;
const limit = { inputs: 16, steps: 8, fields: 24, transforms: 5, blocks: 12, rows: 200 };
const keyPattern = /^[a-z][a-z0-9_-]{0,63}$/;
const fieldPattern = /^[a-zA-Z][a-zA-Z0-9_]*(?:\[\])?(?:\.[a-zA-Z][a-zA-Z0-9_]*(?:\[\])?)*$/;
const blockedKeys = new Set(['__proto__', 'prototype', 'constructor']);
const credentialValue = /(?:\b(?:sk|ghp|github_pat)[-_][a-z0-9_-]{16,}|AKIA[A-Z0-9]{16}|eyJ[a-zA-Z0-9_-]{12,}|[0-9a-f]{48,}|[a-zA-Z0-9_-]{64,})/i;
const blockedText = [
  /\b(?:bearer|password|passcode|token|secret|api[-_ ]?key|private[-_ ]?key|local[-_ ]?key|yfn_admin_session)\b|密码|口令|访问令牌|密钥/iu,
  /(?:https?|file|javascript|data|mailto)\s*[:：]|www\.|[a-z0-9-]+\.(?:com|net|org|io|cn|co|dev)\b/iu,
  /\b(?:select\b.*\bfrom|insert\s+into|update\b.*\bset|delete\s+from|(?:drop|alter|create|truncate)\s+table)\b/iu,
  /\b(?:function|eval|import|require)\s*[（(]/iu,
  credentialValue,
];
const plainText = /^[\p{L}\p{N}\p{M} .,\-_%+@，。！？；：、（）·()×≥≤]+$/u;
const datePattern = /^(?!0000)\d{4}-\d{2}-\d{2}$/;
const dailyScopePattern = /^[A-F0-9]{64}$/;
const dailyDatasets = new Set(['domestic_inventory_daily', 'fba_inventory_age_daily', 'buyer_voice_daily']);
const dailyDimensions = {
  'coverage[].snapshotDay': '覆盖日期', 'coverage[].status': '发布状态',
  'rows[].snapshotDay': '快照日期', 'rows[].scopeId': '数据范围编号',
  'rows[].sourceAccount': '来源账号', 'rows[].classification': '范围类别',
  'rows[].sku': 'SKU', 'rows[].msku': 'MSKU', 'rows[].asin': 'ASIN', 'rows[].fnsku': 'FNSKU',
};
const catalog = new Map(listDatasets().map(dataset => [dataset.id + '@' + dataset.version, dataset]));
const dimensions = new Map([
  ['inventory_aging@1', { 'buckets[].key': '库龄区间' }],
  ['order_time@1', {
    'current.period.start': '实际开始日期', 'current.period.end': '实际结束日期',
    'comparison.period.start': '对比开始日期', 'comparison.period.end': '对比结束日期',
  }],
  ['sales@2', {
    'rows[].identity.asin': 'ASIN', 'rows[].identity.sku': 'SKU',
    'rows[].identity.sourceAccount': '来源账号', 'rows[].identity.currency': '币种',
  }],
  ['domestic_inventory_skus@1', {
    'rows[].sku': 'SKU', 'rows[].productName': '商品名称', 'rows[].sourceAccount': '来源账号', 'rows[].unit': '单位',
  }],
  ['domestic_inventory_daily@1', { ...dailyDimensions, 'rows[].warehouseId': '仓库', 'rows[].unit': '单位' }],
  ['fba_inventory_age_daily@1', { ...dailyDimensions, 'rows[].warehouseId': '仓库', 'rows[].unit': '单位' }],
  ['buyer_voice_daily@1', { ...dailyDimensions, 'rows[].marketId': '站点' }],
]);

function invalid(code, path) {
  const message = (code === 'invalidInputs' ? '输入无效' : '功能包声明无效') + '（' + path + '）';
  throw Object.assign(new Error(message), { status: 400, code });
}

function plain(value) {
  return value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype;
}

function shape(value, required, optional = []) {
  if (!plain(value) || !required.every(key => Object.hasOwn(value, key))) return false;
  return Reflect.ownKeys(value).every(key => typeof key === 'string' && !blockedKeys.has(key) &&
    (required.includes(key) || optional.includes(key)));
}

function id(value) {
  return typeof value === 'string' && keyPattern.test(value) && !blockedKeys.has(value) && !credentialValue.test(value);
}

function pathField(value) {
  return typeof value === 'string' && value.length <= 160 && fieldPattern.test(value) &&
    (value.match(/\[\]/g) ?? []).length <= 1 && !value.endsWith('[]') &&
    value.split('.').every(part => !blockedKeys.has(part.replace('[]', '')));
}

function text(value, maxLength) {
  return typeof value === 'string' && value.length <= maxLength && value.trim() !== '' &&
    plainText.test(value) && !blockedText.some(pattern => pattern.test(value));
}

function date(value) {
  return typeof value === 'string' && datePattern.test(value) && Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value;
}

function scalar(value) {
  return value === null || typeof value === 'boolean' || Number.isSafeInteger(value) || text(value, 200);
}

function list(value, min, max) {
  if (!Array.isArray(value) || value.length < min || value.length > max) return false;
  const keys = Object.keys(value);
  return keys.length === value.length && keys.every((key, index) => key === String(index));
}

function distinct(values) {
  return new Set(values).size === values.length;
}

function fieldSet(dataset) {
  const fields = dataset.fields.filter(field => pathField(field.id));
  const extra = dimensions.get(dataset.id + '@' + dataset.version) ?? {};
  return new Map([...fields, ...Object.entries(extra).map(([fieldId, meaning]) => ({
    id: fieldId, meaning, summable: false,
  }))].map(field => [field.id, field]));
}

export function packageSourceFields(id, version) {
  const dataset = catalog.get(id + '@' + version);
  return dataset ? structuredClone([...fieldSet(dataset).values()]) : [];
}

function validInputValue(input, value) {
  switch (input.type) {
    case 'string':
      return text(value, input.max ?? 160) && value.length >= (input.min ?? 1);
    case 'integer':
      return Number.isSafeInteger(value) && value >= (input.min ?? Number.MIN_SAFE_INTEGER) &&
        value <= (input.max ?? Number.MAX_SAFE_INTEGER);
    case 'enum':
      return input.options.includes(value);
    case 'boolean':
      return typeof value === 'boolean';
    case 'date':
      return date(value);
    default:
      return false;
  }
}

function validInput(input) {
  if (!shape(input, ['id', 'label', 'type'], ['default', 'options', 'min', 'max']) ||
      !id(input.id) || !text(input.label, 80)) return false;
  const hasRange = Object.hasOwn(input, 'min') || Object.hasOwn(input, 'max');
  if (input.type === 'enum') {
    if (hasRange || !list(input.options, 1, 24) || !distinct(input.options) ||
        !input.options.every(option => option !== null && scalar(option) &&
          typeof option === typeof input.options[0])) return false;
  } else if (['string', 'integer', 'boolean', 'date'].includes(input.type)) {
    if (Object.hasOwn(input, 'options')) return false;
    if (hasRange) {
      if (input.type !== 'string' && input.type !== 'integer') return false;
      if (Object.hasOwn(input, 'min') && !Number.isSafeInteger(input.min) ||
          Object.hasOwn(input, 'max') && !Number.isSafeInteger(input.max) ||
          input.min > input.max) return false;
      if (input.type === 'string' && ((input.min ?? 1) < 1 || (input.max ?? 160) > 160 ||
          (input.min ?? 1) > (input.max ?? 160))) return false;
    }
  } else {
    return false;
  }
  return !Object.hasOwn(input, 'default') || validInputValue(input, input.default);
}

function literal(value) {
  if (scalar(value)) return true;
  if (list(value, 0, limit.rows)) return value.every(scalar);
  return plain(value) && Object.keys(value).length <= limit.fields && Reflect.ownKeys(value).every(key =>
    typeof key === 'string' && !blockedKeys.has(key) && scalar(value[key]));
}

function compatible(input, property) {
  if (input.type === 'enum') return input.options.every(value => Check(property, value));
  if (input.type === 'boolean') return Check(property, true) && Check(property, false);
  const expected = input.type === 'integer' ? 'integer' : 'string';
  const choices = property.anyOf ?? [property];
  return choices.some(choice => [choice.type].flat().includes(expected) && !choice.enum &&
    (expected !== 'integer' || (input.min ?? Number.MIN_SAFE_INTEGER) <= (choice.maximum ?? Number.MAX_SAFE_INTEGER) &&
      (input.max ?? Number.MAX_SAFE_INTEGER) >= (choice.minimum ?? Number.MIN_SAFE_INTEGER))) &&
    (!Object.hasOwn(input, 'default') || Check(property, input.default));
}

function daily(dataset) {
  return dataset.version === 1 && dailyDatasets.has(dataset.id);
}

function scopeParam(dataset, key) {
  return daily(dataset) && key === 'scopeId';
}

function validateParams(params, dataset, inputs, where) {
  const schema = dataset.inputSchema;
  if (!shape(params, schema.required ?? [], Object.keys(schema.properties))) invalid('invalidManifest', where);
  for (const [key, value] of Object.entries(params)) {
    const property = schema.properties[key];
    if (scopeParam(dataset, key)) {
      const input = shape(value, ['input']) && inputs.get(value.input);
      if (!input || input.type !== 'string' || Object.hasOwn(input, 'default') ||
          (input.min ?? 1) > 64 || (input.max ?? 160) < 64) invalid('invalidManifest', where + '.scopeId');
      continue;
    }
    if (shape(value, ['input'])) {
      const input = inputs.get(value.input);
      if (!input || !compatible(input, property)) invalid('invalidManifest', where);
    } else if (!literal(value) || !Check(property, value)) {
      invalid('invalidManifest', where);
    }
  }
}

function validParams(dataset, params) {
  if (!Check(dataset.inputSchema, params)) return false;
  for (const key of ['startDate', 'endDate']) {
    if (params[key] != null && !date(params[key])) return false;
  }
  if (params.startDate && params.endDate && params.startDate > params.endDate) return false;
  if (daily(dataset)) {
    if (params.mode === 'scopes') {
      return Object.keys(params).every(key => ['mode', 'sourceAccount', 'page', 'pageSize'].includes(key));
    }
    const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
    return typeof params.scopeId === 'string' && dailyScopePattern.test(params.scopeId) &&
      date(params.startDate) && date(params.endDate) && params.endDate <= today &&
      Date.parse(params.endDate) - Date.parse(params.startDate) <= 30 * 86400000;
  }
  if (dataset.id !== 'order_time') return true;
  const { periodMode = 'week', weeks, from, to, target = 'all', value = '' } = params;
  const period = periodMode === 'month' ? /^(?!0000)\d{4}-(0[1-9]|1[0-2])$/ : /^(?!0000)\d{4}$/;
  if (periodMode === 'week' ? weeks === undefined || from !== undefined || to !== undefined
    : weeks !== undefined || !period.test(from) || !period.test(to) || from > to) return false;
  if (target === 'asin') return /^[a-z0-9]{10}$/i.test(value);
  return target !== 'category' || value.trim() !== '';
}

function resolveParams(params, values) {
  return Object.fromEntries(Object.entries(params).map(([key, value]) => [
    key, shape(value, ['input']) ? values[value.input] : value,
  ]));
}

/**
 * Discover a daily scope with mode:"scopes" and an exact sourceAccount.
 * Select rows[].scopeId in a table. Copy the returned ID into a dedicated
 * string input with no default on a mode:"rows" step for the same dataset
 * and account, and supply startDate and endDate. Discovery is an explicit run.
 */
function scopeInputs(steps) {
  return new Set(steps.filter(step => daily(step.dataset) && Object.hasOwn(step.params, 'scopeId'))
    .map(step => step.params.scopeId.input));
}

function collection(field) {
  return field.includes('[]') ? field.split('[]', 1)[0] : null;
}

const orderTotals = new Set(['current.total.orders', 'current.total.units']);

function registeredCompare(dataset, step, transform, inputs) {
  const { current, previous } = transform;
  const compare = step.params.compare;
  const modes = shape(compare, ['input']) ? inputs.get(compare.input)?.options : [compare];
  return dataset.id === 'order_time' && dataset.version === 1 &&
    orderTotals.has(current) && previous === current.replace(/^current\./, 'comparison.') &&
    modes?.every(mode => mode === 'previous' || mode === 'lastYear');
}

function registeredShare(dataset, field, selected) {
  return dataset.id === 'order_time' && dataset.version === 1 && selected.get(field)?.summable &&
    /^current\.by(?:Hour|Weekday)\[\]\.(?:orders|units)$/.test(field);
}

/**
 * Transforms run in declaration order. Use { op:"filter", field, eq },
 * { op:"sort", field, direction:"asc"|"desc" }, { op:"topN", n },
 * { op:"compare", current, previous, as }, or { op:"share", field, as }.
 * compare subtracts the matching published prior total from the current total.
 * share divides by the complete series total, excluding orders without a known
 * hour for hourly shares. Use calculated `as` names in blocks, never in steps.fields.
 * Calculate shares before filtering or limiting. Row operations use one
 * collection. Charts pair an x field (or $index, the original zero-based
 * row index) and a y field from the same collection.
 */
function validateTransforms(step, dataset, selected, inputs, where) {
  if (!Object.hasOwn(step, 'transforms')) return;
  if (!list(step.transforms, 0, limit.transforms)) invalid('invalidManifest', where);
  const collections = new Set([...selected.values()].map(field => field.collection).filter(Boolean));
  let limited = false;
  for (const operation of step.transforms) {
    const field = selected.get(operation?.field);
    switch (operation?.op) {
      case 'filter':
        if (!shape(operation, ['op', 'field', 'eq']) || !field?.collection || collections.size !== 1 ||
            !scalar(operation.eq)) invalid('invalidManifest', where);
        limited = true;
        break;
      case 'sort':
        if (!shape(operation, ['op', 'field', 'direction']) || !field?.collection || collections.size !== 1 ||
            !['asc', 'desc'].includes(operation.direction)) invalid('invalidManifest', where);
        break;
      case 'topN':
        if (!shape(operation, ['op', 'n']) || collections.size !== 1 || !Number.isSafeInteger(operation.n) ||
            operation.n < 1 || operation.n > limit.rows) invalid('invalidManifest', where);
        limited = true;
        break;
      case 'compare':
        if (!shape(operation, ['op', 'current', 'previous', 'as']) || !selected.has(operation.current) ||
            !selected.has(operation.previous) || !registeredCompare(dataset, step, operation, inputs)) {
          invalid('invalidManifest', where);
        }
        break;
      case 'share':
        if (!shape(operation, ['op', 'field', 'as']) || limited || !registeredShare(dataset, operation.field, selected)) {
          invalid('invalidManifest', where);
        }
        break;
      default:
        invalid('invalidManifest', where);
    }
    if (operation.op === 'compare' || operation.op === 'share') {
      if (!id(operation.as) || selected.has(operation.as)) invalid('invalidManifest', where);
      selected.set(operation.as, { unit: operation.op === 'share' ? 'ratio' : 'count',
        collection: operation.op === 'share' ? field.collection : null });
    }
  }
}

function validateStep(step, inputs, where) {
  if (!shape(step, ['id', 'title', 'dataset', 'params', 'fields'], ['transforms']) || !id(step.id) ||
      !text(step.title, 80) || !shape(step.dataset, ['id', 'version']) || !id(step.dataset.id) ||
      !Number.isSafeInteger(step.dataset.version) || step.dataset.version < 1) invalid('invalidManifest', where);
  const dataset = catalog.get(step.dataset.id + '@' + step.dataset.version);
  if (!dataset) invalid('invalidManifest', where + '.dataset');

  validateParams(step.params, dataset, inputs, where + '.params');
  if (daily(dataset)) {
    const { mode, scopeId, startDate, endDate } = step.params;
    if (mode === 'rows' ? !scopeId || !startDate || !endDate :
      mode !== 'scopes' || Object.keys(step.params).some(key =>
        !['mode', 'sourceAccount', 'page', 'pageSize'].includes(key))) invalid('invalidManifest', where + '.params');
  }
  const refs = Object.values(step.params).filter(value => shape(value, ['input']));
  if (refs.every(({ input }) => Object.hasOwn(inputs.get(input), 'default'))) {
    const defaults = Object.fromEntries(refs.map(({ input }) => [input, inputs.get(input).default]));
    if (!validParams(dataset, resolveParams(step.params, defaults))) invalid('invalidManifest', where + '.params');
  }

  const fields = fieldSet(dataset);
  if (!list(step.fields, 1, limit.fields) || !distinct(step.fields) ||
      !step.fields.every(field => fields.has(field))) invalid('invalidManifest', where + '.fields');
  const selected = new Map(step.fields.map(field => [field, { ...fields.get(field), collection: collection(field) }]));
  validateTransforms(step, dataset, selected, inputs, where + '.transforms');
  return selected;
}

function validBlock(block, steps) {
  if (!shape(block, ['type', 'title', 'stepId', 'fields'], ['labels']) || !text(block.title, 80) ||
      !['metric', 'table', 'line', 'bar'].includes(block.type) ||
      !list(block.fields, 1, limit.fields) || !distinct(block.fields)) return false;
  const selected = steps.get(block.stepId);
  if (!selected) return false;
  if (Object.hasOwn(block, 'labels') &&
      (!list(block.labels, block.fields.length, block.fields.length) ||
        !block.labels.every(label => text(label, 80)))) return false;

  const chart = block.type === 'line' || block.type === 'bar';
  const [x, y] = block.fields;
  if (chart && block.fields.length !== 2) return false;
  const actual = chart && x === '$index' ? [y] : block.fields;
  if (!actual.every(field => selected.has(field))) return false;
  const groups = new Set(actual.map(field => selected.get(field).collection));
  if (groups.size !== 1) return false;
  if (chart) return Boolean(selected.get(y).unit && selected.get(y).collection);
  return block.type !== 'metric' || actual.length === 1 &&
    Boolean(selected.get(x).unit) && selected.get(x).collection === null;
}

/**
 * Validate an uploaded JSON object. The returned object is the manifest;
 * the caller owns persistence and version immutability.
 */
export function validateManifest(manifest) {
  if (!shape(manifest, ['schemaVersion', 'id', 'version', 'title', 'inputs', 'steps', 'blocks'], ['description']) ||
      manifest.schemaVersion !== 1 || !id(manifest.id) || !Number.isSafeInteger(manifest.version) ||
      manifest.version < 1 || !text(manifest.title, 80) ||
      Object.hasOwn(manifest, 'description') && !text(manifest.description, 1000)) invalid('invalidManifest', 'manifest');
  if (!list(manifest.inputs, 0, limit.inputs) || !manifest.inputs.every(validInput) ||
      !distinct(manifest.inputs.map(input => input.id))) invalid('invalidManifest', 'inputs');
  if (!list(manifest.steps, 1, limit.steps)) invalid('invalidManifest', 'steps');
  if (!list(manifest.blocks, 1, limit.blocks)) invalid('invalidManifest', 'blocks');

  const inputs = new Map(manifest.inputs.map(input => [input.id, input]));
  const steps = new Map();
  for (const [index, step] of manifest.steps.entries()) {
    const where = 'steps[' + index + ']';
    const selected = validateStep(step, inputs, where);
    if (steps.has(step.id)) invalid('invalidManifest', where + '.id');
    steps.set(step.id, selected);
  }
  const scopes = scopeInputs(manifest.steps);
  for (const step of manifest.steps) {
    for (const [key, value] of Object.entries(step.params)) {
      if (shape(value, ['input']) && scopes.has(value.input) && !scopeParam(step.dataset, key)) {
        invalid('invalidManifest', step.id + '.params');
      }
    }
  }
  for (const [index, block] of manifest.blocks.entries()) {
    if (!validBlock(block, steps)) invalid('invalidManifest', 'blocks[' + index + ']');
  }
  if (Buffer.byteLength(JSON.stringify(manifest), 'utf8') > manifestBytes) invalid('invalidManifest', 'manifest');
  return manifest;
}

/** Bind a validated manifest and return { inputs, steps } before any catalog read. */
export function bindInputs(manifest, values) {
  const names = manifest.inputs.map(input => input.id);
  if (!shape(values, [], names)) invalid('invalidInputs', 'inputs');
  const scopes = scopeInputs(manifest.steps);
  const inputs = Object.fromEntries(manifest.inputs.map(input => {
    const value = Object.hasOwn(values, input.id) ? values[input.id] : input.default;
    const valid = scopes.has(input.id) ? typeof value === 'string' && dailyScopePattern.test(value) :
      validInputValue(input, value);
    if (!valid) invalid('invalidInputs', input.id);
    return [input.id, value];
  }));
  const steps = manifest.steps.map(step => {
    const params = resolveParams(step.params, inputs);
    if (!validParams(catalog.get(step.dataset.id + '@' + step.dataset.version), params)) {
      invalid('invalidInputs', step.id + '.params');
    }
    return { ...step, params };
  });
  return { inputs, steps };
}
