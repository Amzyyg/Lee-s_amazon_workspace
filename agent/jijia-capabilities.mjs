import { Check } from 'typebox/value';

const field = (id, label, type, extra = {}) => ({ id, label, type, required: false, ...extra });
const date = (id, label) => field(id, label, 'date', { required: true });
const pagination = [
  field('page', '页码', 'integer', { default: 1 }),
  field('pageSize', '每页条数', 'enum', { options: [25, 50, 100], default: 25 }),
];
const filters = (...ids) => ids.map(id => field(id, id.toUpperCase(), 'string'));
const pagingArgs = ({ page, pageSize }) => ({ page, pagesize: pageSize });
const optional = (input, id, arg = id, convert = value => value) =>
  Object.hasOwn(input, id) ? { [arg]: convert(input[id]) } : {};
const column = (id, label, ...paths) => ({ id, label, paths: paths.length ? paths : [id] });
const amountColumn = (id, label, source) => ({
  ...column(id, label, source + 'Amount.currencyAmount', source), currencyPath: source + 'Amount.currencyCode',
});
const site = column('marketId', '站点');
const warehouse = column('warehouseId', '仓库编号');
const asin = column('asin', 'ASIN');
const sku = column('sku', 'SKU');
const msku = column('msku', 'MSKU');
const yuan = '人民币（积加折算）';
const single = value => [value];

function ageOver180(row) {
  const amounts = [row.inventoryAge6to9Month, row.inventoryAge9to12Month, row.inventoryAge12MonthUp]
    .map(value => typeof value === 'string' && /^-?\d+(?:\.\d+)?$/.test(value.trim()) ? Number(value) : value);
  return amounts.every(Number.isFinite) ? amounts.reduce((total, amount) => total + amount, 0) : null;
}

// 072 sales uses reporting_project.py. 107 inventory uses daily_snapshot_retention.py and inventory-aging-contract.md.
export const jijiaCapabilities = [
  {
    id: 'sales-performance', label: '销售表现', tool: 'post_operation_sts_salesAnalysis_page',
    modules: ['stats', 'data'], description: '按所选维度查看销售、订单、件数和退款。金额由积加折算为人民币。',
    inputs: [
      date('beginDate', '开始日期'), date('endDate', '结束日期'),
      field('groupByType', '分组', 'enum', { options: ['asin', 'seller_sku', 'sku', 'market'], default: 'asin' }),
      ...filters('asin', 'msku'), ...pagination,
    ],
    args(input) {
      const { beginDate, endDate, groupByType } = input;
      return { beginDate, endDate, groupByType, showCurrencyType: 'YUAN', ...pagingArgs(input),
        ...optional(input, 'asin'), ...optional(input, 'msku') };
    },
    columns: [site, asin, msku, sku, { id: 'currency', label: '币种', value: yuan },
      amountColumn('sales', '销售额', 'orderProductSales'),
      column('orders', '订单量'), column('unitsOrdered', '销量'), column('refunds', '退款数'),
      column('returns', '退货数'), amountColumn('refundAmount', '退款金额', 'returnProductSales')],
    identity: site, scope: yuan,
  },
  {
    id: 'product-inventory', label: '产品库存与库龄', tool: 'post_purchase_store_inventory_page',
    modules: ['store', 'inventory', 'data'], description: '按仓库查看产品库存数量及库龄。',
    inputs: [...filters('asin', 'msku', 'sku'), ...pagination],
    args(input) {
      return { ...pagingArgs(input), filterQuantity: false,
        ...optional(input, 'asin', 'asinList', single), ...optional(input, 'msku', 'mskuList', single),
        ...optional(input, 'sku', 'skuList', single) };
    },
    identity: warehouse,
    columns: [warehouse, column('warehouseType', '仓库类型'), asin, msku, sku,
      column('availableQuantity', '可用'), column('reservedQuantity', '预留'), column('inboundQuantity', '在途'),
      column('inventoryQuantity', '在库'), column('defectiveQuantity', '不可售'),
      column('age0To30', '0–30 天', 'inventoryAge0to1Month'), column('age31To60', '31–60 天', 'inventoryAge1to2Month'),
      column('age61To90', '61–90 天', 'inventoryAge2to3Month'), column('age91To180', '91–180 天', 'inventoryAge3to6Month'),
      { id: 'ageOver180', label: '181 天及以上', read: ageOver180 }],
    scope: '当前库存快照，含 FBA 及其他仓库，请按仓库类型区分',
  },
];

const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const unsupportedShape = ['allOf', 'anyOf', 'oneOf', '$ref', 'if', 'not', 'dependentSchemas', 'dependentRequired'];
const objectShape = schema => record(schema) && schema.type === 'object' && record(schema.properties) &&
  !unsupportedShape.some(key => Object.hasOwn(schema, key));
const wrapperName = /^[a-zA-Z_][a-zA-Z0-9_-]{0,127}$/;
const safeWrapper = name => wrapperName.test(name) && !['__proto__', 'prototype', 'constructor'].includes(name);
const examples = {
  beginDate: '2026-01-01', endDate: '2026-01-01',
  asin: 'B000000000', msku: 'example-msku', sku: 'example-sku',
};

function accepts(schema, args) {
  try { return Check(schema, args); } catch { return false; }
}

export function presetArguments(capability, schema) {
  const baseline = Object.fromEntries(capability.inputs.filter(input => input.required || input.default !== undefined)
    .map(input => [input.id, input.default ?? examples[input.id]]));
  const full = { ...baseline, ...Object.fromEntries(capability.inputs.filter(input => Object.hasOwn(examples, input.id))
    .map(input => [input.id, examples[input.id]])) };
  const expected = Object.keys(capability.args(full));
  const entries = objectShape(schema) ? Object.entries(schema.properties) : [];
  const [wrapper, inner] = entries.length === 1 ? entries[0] : [];
  const nested = wrapper !== undefined && safeWrapper(wrapper) && objectShape(inner);
  const shape = nested ? inner : schema;
  const wrap = args => nested ? { [wrapper]: args } : args;
  const missing = expected.filter(name => !objectShape(shape) || !Object.hasOwn(shape.properties, name));
  const required = Array.isArray(shape?.required) ? shape.required : [];
  if (missing.length) return { detail: '缺少参数：' + missing.join('、') };
  if (required.some(name => !Object.hasOwn(capability.args(baseline), name))) {
    return { detail: '工具要求额外参数或将可选筛选设为必填。应用支持：' + expected.join('、') };
  }
  const samples = [baseline, full, ...capability.inputs.flatMap(input => {
    const values = input.options ?? (input.type === 'boolean' ? [true, false] : []);
    return values.map(value => ({ ...full, [input.id]: value }));
  })];
  if (samples.some(sample => !accepts(schema, wrap(capability.args(sample))))) {
    return { detail: '参数类型、枚举或对象结构不符。应用支持：' + expected.join('、') };
  }
  return { build: input => wrap(capability.args(input)) };
}

const envelopes = [value => value, value => value?.data, value => value?.data?.data];
const successCodes = new Set([0, 200, '0', '200']);
const coverageFields = ['hasMore', 'truncated', 'hasNext', 'hasNextPage'];
const hasError = value => {
  if (Array.isArray(value)) return value.length !== 0;
  if (record(value)) return Object.keys(value).length !== 0;
  return value != null && value !== '';
};
const businessOk = value => ['code', 'status'].every(field => !Object.hasOwn(value, field) || successCodes.has(value[field])) &&
  (!Object.hasOwn(value, 'success') || value.success === true || value.success === 'true') &&
  !hasError(value.error) && !hasError(value.errors);
const typeOf = value => value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;

export function presetPage(payload, safeName) {
  const layers = envelopes.map(select => select(payload)).filter(record);
  const page = layers.find(layer => Object.hasOwn(layer, 'rows'));
  if (layers.every(businessOk) && Array.isArray(page?.rows) && page.rows.every(record)) {
    const flags = layers.flatMap(layer => coverageFields.filter(field => Object.hasOwn(layer, field))
      .map(field => layer[field]));
    const total = typeof page.total === 'string' && /^\d+$/.test(page.total) ? Number(page.total) : page.total;
    return { rows: page.rows, total, hasMore: flags.some(flag => flag === true || flag === 'true'),
      unknownCoverage: flags.some(flag => ![true, false, 'true', 'false'].includes(flag)) };
  }
  return { detail: presetShapeDetail(payload, safeName) };
}

export function presetShapeDetail(payload, safeName) {
  const fields = record(payload) ? Object.entries(payload).slice(0, 20).flatMap(([name, value]) =>
    /^[a-zA-Z_][a-zA-Z0-9_-]{0,63}$/.test(name) && safeName(name) ? [name + ' (' + typeOf(value) + ')'] : []) : [];
  return '积加返回的数据格式或业务状态不符合预期。顶层字段：' + (fields.join('、') || typeOf(payload));
}
