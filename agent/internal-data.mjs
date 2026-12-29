import { readDataset } from './catalog.mjs';
import { dataError, inputValues, jijiaModules, object, safeCell, sourceDate } from './jijia-mcp.mjs';

export const internalDataPath = '/api/agent/v2/internal-data';
const select = (id, label, options, value) => ({ id, label, type: 'enum', required: false, options, default: value });
const input = (id, label, type, required = false, value) => ({ id, label, type, required, default: value });
const columns = (...entries) => entries.map(([id, label]) => ({ id, label }));
const saleLabels = { salesAnalysis: 'ASIN 维度', productAnalyzeMultiIndex: '来源维度' };

const sales = {
  id: 'sales@2', label: '销售报表', revision: '1',
  description: '按选定销售口径查看商品销售、订单和件数。日期按上海业务日，金额按返回币种显示。',
  inputs: [
    input('startDate', '开始日期', 'date', true), input('endDate', '结束日期', 'date', true),
    select('source', '销售口径', Object.keys(saleLabels), 'salesAnalysis'),
    input('marketId', '站点编号', 'string'),
    input('term', '商品关键词', 'string'), select('termField', '商品字段', ['asin', 'sku'], 'asin'),
    input('page', '页码', 'integer', false, 1),
    select('pageSize', '每页条数', [25, 50, 100, 200], 25),
  ],
  columns: columns(['sourceAccount', '来源账号'], ['marketId', '站点'], ['asin', 'ASIN'], ['sku', 'SKU'],
    ['currency', '币种'], ['sales', '销售额'], ['orders', '订单数'], ['units', '件数']),
  scope(params) {
    return [saleLabels[params.source], params.startDate + ' 至 ' + params.endDate + '（上海业务日）',
      params.marketId ? '站点 ' + params.marketId + '（各来源账号）' : '全部站点及来源账号',
      ...(params.term ? [params.termField.toUpperCase() + ' ' + params.term] : []), '第 ' + params.page + ' 页'].join(' · ');
  },
  rows(data) {
    return data.rows?.map(({ identity, metrics }) => ({
      sourceAccount: identity?.sourceAccount, marketId: identity?.marketId, asin: identity?.asin, sku: identity?.sku,
      currency: identity?.currency === 'unknown' ? null : identity?.currency,
      sales: metrics?.sales?.value, orders: metrics?.orders?.value, units: metrics?.units?.value,
    }));
  },
  gaps(data, { params }) {
    const coverage = data.sourceCoverage?.datesCovered ?? data.coverage;
    const scope = params.marketId ? '所选站点及各来源账号' : '各站点及各来源账号';
    const gaps = ['销售发布时间和日期覆盖按报表来源整体统计，' + scope + '的覆盖尚未确认。'];
    if (coverage?.missingDates?.length) gaps.push('销售来源整体也有未覆盖日期。');
    if (data.rows?.length === 0) gaps.push('本次查询未返回销售记录，无法确认是否缺报。');
    return gaps;
  },
};

const ageLabels = {
  age0To30: '0–30 天', age31To60: '31–60 天', age61To90: '61–90 天', age91To180: '91–180 天', ageOver180: '181 天及以上',
};
const aging = {
  id: 'inventory_aging@1', label: 'FBA 库存库龄', revision: '1',
  description: '查看来源快照中的库龄分桶数量和货值。单独统计的在售量为可用加预留，可能与分桶合计有差异。',
  inputs: [select('shop', '账号', ['all', 'AZ01', 'AZ12'], 'all'), select('region', '区域', ['all', 'UK', 'EU'], 'all')],
  columns: columns(['bucket', '库龄'], ['quantity', '库龄数量'], ['value', '库龄货值'], ['currency', '币种']),
  scope({ shop, region }) {
    return (shop === 'all' ? '全部账号' : shop) + ' · ' + (region === 'all' ? '全部区域' : region) + ' · 库存快照';
  },
  rows(data) {
    if (data.rowCount === 0) return [];
    return data.buckets?.map(bucket => ({
      bucket: ageLabels[bucket.key] ?? bucket.key, quantity: bucket.quantity?.value,
      value: bucket.value?.value, currency: data.currency,
    }));
  },
  gaps(data, { now, secrets }) {
    const shanghaiYesterday = new Date(now() + 8 * 3600000 - 86400000).toISOString().slice(0, 10);
    const date = sourceDate(data.asOf);
    const day = date?.length > 10 ? new Date(Date.parse(date) + 8 * 3600000).toISOString().slice(0, 10) : date;
    const gaps = [];
    if (day && day < shanghaiYesterday) gaps.push('库存快照早于上海昨日。');
    if (data.completeness === 'unavailable' || data.warnings?.includes('noPublishedSnapshot')) {
      gaps.push('所选范围尚无已发布的库存快照。');
    } else if (data.rowCount === 0 && !data.completeness) {
      gaps.push('空结果缺少库存快照发布状态。');
    }
    const mismatch = data.quality?.ageBalanceMismatchRows;
    if (mismatch > 0 || data.warnings?.includes('ageBalanceMismatch')) {
      const count = Number.isSafeInteger(mismatch) && mismatch > 0 ? mismatch + ' 条库存记录' : '部分库存记录';
      const selling = safeCell(data.summary?.sellingQuantity?.value, secrets);
      gaps.push(count + '的库龄分桶数量合计与在售量（可用加预留）不一致。' +
        (selling === null ? '' : '本次快照的在售量为 ' + selling + '。'));
    }
    if (data.warnings?.includes('missingValues')) gaps.push('库存快照有缺失值。');
    if (data.warnings?.includes('missingSku')) {
      const count = data.quality?.missingSkuRows;
      gaps.push(Number.isSafeInteger(count) && count > 0 ? count + ' 条库存记录缺少 SKU。' : '部分库存记录缺少 SKU。');
    }
    return gaps;
  },
};

const orderTime = {
  id: 'order_time@1', label: '出单时间分布', revision: '1',
  description: '按站点当地时间查看每小时订单和件数，单列缺小时记录。',
  inputs: [select('weeks', '周数', [4, 8, 12], 4), input('countryCodes', '国家或地区代码', 'string[]', false, ['GB'])],
  columns: columns(['hour', '当地购买小时'], ['orders', '订单数'], ['units', '件数']),
  scope({ weeks, countryCodes }, data) {
    const period = data.current?.period;
    const window = period?.start && period?.end ? period.start + ' 至 ' + period.end : '最近 ' + weeks + ' 周';
    return countryCodes.map(code => code.trim().toUpperCase()).join('、') + ' · ' + window + ' · 站点当地时间';
  },
  rows(data) {
    if (data.current?.total?.orders === 0) return [];
    const hourly = data.current?.byHour?.map((row, hour) =>
      ({ hour: String(hour).padStart(2, '0') + ':00', orders: row.orders, units: row.units }));
    return hourly && [...hourly, { hour: '小时未知', ...data.current.missingHour }];
  },
  gaps(data) {
    return data.coverage?.state === 'complete' ? [] : ['出单来源的日期覆盖不完整或尚未确认。'];
  },
};

const internal = [sales, aging, orderTime];
const errors = {
  invalidRequest: [400, '请求格式或查询参数无效。'],
  loginRequired: [401, '请登录后继续。'],
  sourceDenied: [403, '该只读能力、凭据或数据范围未获准。'],
  notFound: [404, '接口不存在。'],
  revisionConflict: [409, '查询能力或积加工具版本已变化，请刷新并核对授权。'],
  settingsConflict: [409, '积加设置已更新，请刷新后重试。'],
  invalidCredentials: [422, '积加凭证为空或格式无效。'],
  turnLimit: [429, '当前运行任务已满，请稍后再试。'],
  rateLimited: [429, '积加请求达到共享频率上限，请稍后再试。'],
  upstreamFailed: [502, '数据来源未返回可用结果。'],
  sourceUnavailable: [503, '该数据来源尚未配置或暂不可用。'],
  authUnavailable: [503, '登录验证暂不可用。'],
  settingsUnavailable: [503, '积加设置无法读取或保存，请检查存储配置和权限。'],
};

export function createInternalData({ jijia, localKey, fetchImpl, preview, getSecrets, now = Date.now }) {
  async function query(body, { cookie, signal, secrets, latestSecrets, jijiaContext }) {
    const { source, capabilityId, revision, params } = body;
    if (Object.keys(body).length !== 4 || !['internal', 'jijia'].includes(source) || typeof capabilityId !== 'string' ||
        typeof revision !== 'string' || !object(params)) throw dataError('invalidRequest');
    if (source === 'jijia') {
      const { client, document, assertCurrent } = jijiaContext();
      return client.query(body, { signal, secrets, getSecrets: latestSecrets, assertCurrent,
        markChanged: id => jijia.markChanged(id, document.revision),
      });
    }
    const capability = internal.find(item => item.id === capabilityId);
    if (!capability) throw dataError('sourceDenied');
    if (capability.revision !== revision) throw dataError('revisionConflict');
    const values = inputValues(capability.inputs, params, secrets);
    const [id, version] = capabilityId.split('@');
    let result;
    try {
      result = await readDataset({ id, version: Number(version), params: values }, {
        cookie, localKey, signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]), fetchImpl,
      });
    } catch (error) {
      if (error.code === 'INVALID_PARAMS') throw dataError('invalidRequest');
      if (error.message === 'Authentication required') throw dataError('loginRequired');
      throw dataError('sourceUnavailable');
    }

    const { data } = result;
    secrets = latestSecrets();
    const rawRows = capability.rows(data);
    const rows = (rawRows ?? []).map(row => Object.fromEntries(capability.columns
      .map(({ id }) => [id, safeCell(row[id], secrets)])));
    const gaps = capability.gaps(data, { params: values, now, secrets });
    if (data.truncated) gaps.push('结果只覆盖本次返回的部分记录。');
    // The catalog projects unused fields such as the upper bound of an open-ended age bucket.
    // Use the source's completeness and the fields this table actually presents.
    if (data.completeness && !['complete', 'empty'].includes(data.completeness) ||
        !rawRows || rows.some(row => Object.values(row).includes(null))) {
      gaps.push('来源证据不全或部分字段缺失。');
    }
    return { source, state: gaps.length ? 'incomplete' : rows.length ? 'ok' : 'empty',
      scope: safeCell(capability.scope(values, data), secrets) ?? '所选查询范围',
      fetchedAt: result.fetchedAt, asOf: sourceDate(safeCell(data.asOf ?? data.lastPublishedAt, secrets)),
      columns: capability.columns, rows, truncated: data.truncated === true, gaps };
  }

  return async function handle({ path, settingsRoute, req, res, json, cookie, readWriteBody, reserve, watch, verify }) {
    const fail = (code, detail) => {
      const known = Object.hasOwn(errors, code) ? code : 'upstreamFailed';
      const [status, message] = errors[known];
      return json(res, status, { error: { code: known, message: detail ?? message } });
    };
    if (settingsRoute && req.method === 'GET') {
      try { return json(res, 200, jijia.snapshot().view); } catch { return fail('settingsUnavailable'); }
    }
    if (!settingsRoute && path === '/options' && req.method === 'GET') {
      let options;
      try { options = jijia.snapshot([localKey, ...getSecrets()]).options; } catch {
        options = { state: 'unavailable', modules: jijiaModules, capabilities: [] };
      }
      return json(res, 200, { internal: internal.map(({ id, label, revision, description, inputs }) =>
        ({ id, label, revision, description, inputs })), jijia: { ...options, ...(preview && { preview: true }) } });
    }
    if (req.method !== 'POST' || !settingsRoute && !['/discover', '/query'].includes(path)) {
      return fail(settingsRoute ? 'invalidRequest' : 'notFound');
    }
    const body = await readWriteBody();
    if (!body || res.destroyed) return;
    const release = reserve();
    if (!release) return fail('turnLimit');
    const controller = new AbortController();
    const { signal } = controller;
    const clear = watch(reason => controller.abort(reason));
    const disconnect = () => controller.abort('disconnected');
    res.once('close', disconnect);
    async function checkSession() {
      signal.throwIfAborted();
      const status = await verify();
      signal.throwIfAborted();
      if (status !== 204) throw dataError(status === 401 ? 'loginRequired' : 'authUnavailable');
    }
    try {
      if (res.destroyed) return;
      signal.throwIfAborted();
      const protectedSecrets = [localKey, cookie.slice('yfn_admin_session='.length), ...getSecrets()];
      const secrets = [...protectedSecrets, ...jijia.secrets()];
      const latestSecrets = () => [...secrets, ...getSecrets(), ...jijia.secrets()];
      let jijiaRevision;
      function assertCurrent() {
        if (jijiaRevision !== undefined && jijia.snapshot().document.revision !== jijiaRevision) {
          throw dataError('revisionConflict');
        }
      }
      function jijiaContext() {
        const snapshot = jijia.snapshot(protectedSecrets);
        jijiaRevision = snapshot.document.revision;
        return { ...snapshot, assertCurrent };
      }
      let result;
      if (settingsRoute) {
        result = await jijia.change(body, { signal, verify: checkSession, protectedSecrets });
      } else if (path === '/discover') {
        if (Object.keys(body).length !== 1 || typeof body.module !== 'string') throw dataError('invalidRequest');
        const { client } = jijiaContext();
        result = await client.discover(body.module, { signal, secrets, getSecrets: latestSecrets });
      } else {
        result = await query(body, { cookie, signal, secrets, latestSecrets, jijiaContext });
      }
      if (!settingsRoute) await checkSession();
      signal.throwIfAborted();
      assertCurrent();
      return json(res, 200, result);
    } catch (error) {
      if (signal.reason === 'disconnected' || res.destroyed) return;
      if (!signal.aborted && error?.code === 'rateLimited' && Number.isSafeInteger(error.retryAfter) && error.retryAfter > 0) {
        res.setHeader('Retry-After', String(error.retryAfter));
      }
      if (signal.aborted) return fail(signal.reason === 'revoked' ? 'loginRequired' : 'authUnavailable');
      if (settingsRoute && !['invalidRequest', 'invalidCredentials', 'settingsConflict', 'settingsUnavailable',
        'rateLimited', 'loginRequired', 'authUnavailable'].includes(error?.code)) return fail('settingsUnavailable');
      return fail(error?.code, error?.code === 'upstreamFailed' ? error.detail : undefined);
    } finally {
      res.off('close', disconnect);
      clear();
      release();
    }
  };
}
