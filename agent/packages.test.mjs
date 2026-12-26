import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { readDataset } from './catalog.mjs';
import { buildPackageReport } from './packages/report.mjs';
import { bindInputs, validateManifest } from './packages/schema.mjs';
import { createPackageStore } from './packages/store.mjs';

const published = '2024-02-01T04:30:00Z';
const sampleSecret = 'synthetic-transport-key';
const auth = { cookie: 'yfn_admin_session=' + 'a'.repeat(64), localKey: sampleSecret };
const bad = { code: 'invalidManifest' };
const conflict = { code: 'packagesConflict' };

function example(name) {
  return JSON.parse(readFileSync(new URL('./packages/examples/' + name + '.json', import.meta.url), 'utf8'));
}

function directory(t) {
  const base = realpathSync(tmpdir());
  const path = realpathSync(mkdtempSync(join(base, 'yfn-package-test-')));
  assert.equal(dirname(path), base);
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
}

function stock(value = '123456789012345678.12345') {
  return { asOf: published, completeness: 'partial', summary: { sellingQuantity: { value } },
    buckets: [
      { key: 'age0To30', minDays: 0, maxDays: 30, quantity: { value: '0', missingRows: 0 } },
      { key: 'age31To60', minDays: 31, maxDays: null, quantity: { value: null, missingRows: 2 } },
      { key: 'ageOver180', minDays: 181, maxDays: null, quantity: { value: '1.05', missingRows: 0 } },
      { key: 'unrecognized', maxDays: null, quantity: { value: null } },
    ] };
}

function orders(series, { start = '2024-01-04', end = '2024-01-31', total = '3' } = {}) {
  return {
    total: { orders: total }, byHour: series.map(value => ({ orders: value })), missingHour: { orders: 0 },
    period: { start, end, calendarDays: 28 },
  };
}

function result(manifest, data, fetchedAt = '2024-02-01T05:10:00Z') {
  return Object.fromEntries(manifest.steps.map(step => [step.id, {
    dataset: step.dataset, fetchedAt, data,
  }]));
}

test('both JSON templates bind and render through mocked catalog reads', async () => {
  const aging = validateManifest(example('inventory-aging'));
  const order = validateManifest(example('order-time'));
  const distribution = { asOf: published, current: orders([0, null, 3]), coverage: { state: 'unknown', verifiedThrough: null } };
  for (const [manifest, inputs, data, path] of [
    [aging, { shop: 'AZ12', region: 'EU' }, stock(), '/api/inventory/aging'],
    [order, { weeks: 8 }, distribution, '/api/sales/order-time/query'],
  ]) {
    const [step] = bindInputs(manifest, inputs).steps;
    const response = await readDataset({ ...step.dataset, params: step.params }, {
      ...auth,
      fetchImpl: async url => {
        assert.equal(new URL(url).pathname, path);
        return Response.json(data);
      },
    });
    const patch = buildPackageReport(manifest, { [step.id]: response });
    assert.equal(patch.state, 'partial');
    assert.equal(patch.report.blocks[0].asOf, published);
    assert.equal(patch.report.blocks[0].stepId, step.id);
    if (manifest.id === 'inventory-aging') {
      assert.deepEqual(patch.report.blocks[0].rows, [['123456789012345678.12345']]);
      assert.deepEqual(patch.report.blocks[1].rows, [
        ['0 至 30 天', '0'], ['31 至 60 天', null], ['超过 180 天', '1.05'], [null, null],
      ]);
      assert.deepEqual(patch.report.blocks[2].rows.map(row => row[2]), [30, null, '无上限', null]);
    } else {
      assert.deepEqual(patch.report.blocks[1].rows, [[0, 0], [1, null], [2, 3]]);
      assert.deepEqual(patch.report.blocks[2].rows, [['2024-01-04', '2024-01-31', 28, 0]]);
      assert(!Object.hasOwn(patch.report.blocks[1], 'partialDays'));
    }
  }
});

test('registered transforms preserve exact values and use only a complete aligned series', () => {
  const manifest = example('order-time');
  const [step] = manifest.steps;
  step.params.compare = 'previous';
  step.fields.push('comparison.total.orders');
  step.transforms = [
    { op: 'compare', current: 'current.total.orders', previous: 'comparison.total.orders', as: 'change' },
    { op: 'share', field: 'current.byHour[].orders', as: 'share' },
    { op: 'filter', field: 'current.byHour[].orders', eq: 1 },
    { op: 'sort', field: 'share', direction: 'desc' },
    { op: 'topN', n: 1 },
  ];
  manifest.blocks[0].fields = ['change'];
  manifest.blocks[1].fields = ['$index', 'share'];
  const data = {
    asOf: published, current: orders([1, 2, ...Array(22).fill(0)], { total: '9007199254740993.125' }),
    comparison: orders([], { start: '2023-12-07', end: '2024-01-03', total: '9007199254740993.1' }),
  };
  const render = input => buildPackageReport(manifest, result(manifest, input)).report;
  assert.deepEqual(render(data).blocks[0].rows, [['0.025']]);
  assert.deepEqual(render(data).blocks[1].rows, [[0, '0.333333']]);
  assert.deepEqual(render({ ...data, truncated: true }).blocks[1].rows, [[0, null]]);
  assert.deepEqual(render({ ...data, comparison: { total: data.comparison.total } }).blocks[0].rows, [[null]]);
  data.current.byHour[3].orders = null;
  assert.deepEqual(render(data).blocks[1].rows, [[0, null]]);
  assert.throws(() => buildPackageReport({
    ...manifest, steps: [{ ...step, transforms: [{ op: 'join', field: 'current.total.orders' }] }],
  }, {}), bad);
});

test('manifest validation rejects unsafe content, invalid bindings and mixed-grain blocks', () => {
  for (const edit of [
    manifest => { manifest.description = '<script>alert(1)</script>'; },
    manifest => { manifest.description = 'SELECT name FROM inventory'; },
    manifest => { manifest.description = 'https://example.com'; },
    manifest => { manifest.steps[0].fields.push('constructor.prototype'); },
    manifest => { manifest.steps[0].params.weeks = { input: 'unbound' }; },
    manifest => { manifest.steps[0].params.weeks = [4, [8]]; },
    manifest => { manifest.steps[0].params.weeks = 2 ** 53; },
    manifest => { manifest.blocks[1].fields[0] = 'current.period.start'; },
  ]) {
    const manifest = example('order-time');
    edit(manifest);
    assert.throws(() => validateManifest(manifest), bad);
  }
});

test('publication gaps and clipping stay visible while empty trials fail', t => {
  const store = createPackageStore({ packagesDirectory: directory(t) });
  const manifest = example('order-time');
  store.saveDraft({ revision: 0, manifest });
  const trial = store.admit(manifest.id, { mode: 'trial', version: 1, revision: 1, inputs: {} }).run;
  const noData = { current: { period: { start: '2024-01-04', end: '2024-01-31', calendarDays: 28 } },
    coverage: { state: 'unknown' } };
  const empty = buildPackageReport(manifest, result(manifest, noData));
  assert.equal(empty.state, 'failed');
  assert.equal(empty.report.blocks[0].asOf, null);
  assert.deepEqual(empty.report.blocks[0].rows, [[null]]);
  store.updateRun(trial.id, empty);
  assert.equal(store.view().packages[0].versions[0].trialRunId, null);

  const next = store.admit(manifest.id, {
    mode: 'trial', version: 1, revision: store.view().revision, inputs: {},
  }).run;
  const informative = buildPackageReport(manifest, result(manifest, {
    asOf: published, truncated: true, coverage: { state: 'unknown' },
    current: orders(Array(230).fill(1)),
  }));
  assert.equal(informative.state, 'partial');
  assert.equal(informative.report.blocks[1].rows.length, 200);
  assert(informative.report.blocks[1].truncated);
  store.updateRun(next.id, informative);
  assert.equal(store.view().packages[0].versions[0].trialRunId, next.id);
  assert.equal(store.sourceObservations()[0].asOf, published);
});

test('order reports mask synthetic zeros until both dates and included days establish the period', () => {
  const manifest = example('order-time');
  manifest.inputs = [];
  const [step] = manifest.steps;
  step.params = { periodMode: 'month', from: '2099-01', to: '2099-01' };
  step.fields.push('sites[].current.total.orders');
  manifest.blocks.push({ type: 'table', title: '站点订单', stepId: step.id, fields: ['sites[].current.total.orders'] });
  const zero = orders([0, 0], { total: 0 });
  const sites = [{ current: { total: { orders: 0 } } }];
  for (const period of [
    { start: null, end: null, calendarDays: 0 },
    { start: '2024-01-04', end: null, calendarDays: 28 },
    { start: '2024-01-04', end: '2024-01-31', calendarDays: 0 },
    { start: '2024-01-31', end: '2024-01-04', calendarDays: 1 },
  ]) {
    const data = { asOf: published, current: { ...zero, period }, sites };
    const patch = buildPackageReport(manifest, result(manifest, data));
    assert.equal(patch.state, 'failed');
    assert.equal(patch.steps[0].state, 'failed');
    assert(patch.gaps.includes('当前时段没有可用的出单日期。'));
    assert.deepEqual(patch.report.blocks[0].rows, [[null]]);
    assert.deepEqual(patch.report.blocks[1].rows, [[0, null], [1, null]]);
    assert.deepEqual(patch.report.blocks[3].rows, [[null]]);
  }
  step.params = { periodMode: 'month', from: '2024-01', to: '2024-01' };
  const observed = buildPackageReport(manifest, result(manifest, { asOf: published, current: zero, sites }));
  assert.equal(observed.state, 'done');
  assert.equal(observed.steps[0].state, 'done');
  assert.deepEqual(observed.report.blocks[0].rows, [[0]]);
  assert.deepEqual(observed.report.blocks[1].rows, [[0, 0], [1, 0]]);
  assert.deepEqual(observed.report.blocks[3].rows, [[0]]);
});

test('order reports preserve current evidence and mask totals for an unobserved comparison', () => {
  const manifest = example('order-time');
  const [step] = manifest.steps;
  step.params.compare = 'previous';
  step.fields.push('comparison.total.orders', 'sites[].comparison.total.orders');
  manifest.blocks.push({ type: 'metric', title: '对比订单', stepId: step.id, fields: ['comparison.total.orders'] },
    { type: 'table', title: '站点对比订单', stepId: step.id, fields: ['sites[].comparison.total.orders'] });
  const current = orders([2, 1], { total: 3 });
  const comparison = { ...orders([0], { total: 0 }), period: { start: null, end: null, calendarDays: 0 } };
  const data = { asOf: published, current, comparison, sites: [{ comparison: { total: { orders: 0 } } }] };
  const report = buildPackageReport(manifest, result(manifest, data));
  assert.equal(report.state, 'partial');
  assert.deepEqual(report.report.blocks[0].rows, [[3]]);
  assert.deepEqual(report.report.blocks[3].rows, [[null]]);
  assert.deepEqual(report.report.blocks[4].rows, [[null]]);
  assert(report.gaps.includes('对比时段没有可用的出单日期。'));
});

test('other usable steps cannot qualify a trial with an empty order step', t => {
  const store = createPackageStore({ packagesDirectory: directory(t) });
  const aging = example('inventory-aging');
  const order = example('order-time');
  order.inputs = [];
  order.steps[0].params = { periodMode: 'month', from: '2099-01', to: '2099-01' };
  const manifest = { ...aging, steps: [...aging.steps, ...order.steps], blocks: [...aging.blocks, ...order.blocks] };
  store.saveDraft({ revision: 0, manifest });
  const trial = store.admit(manifest.id, { mode: 'trial', version: 1, revision: 1, inputs: {} }).run;
  const current = { ...orders([0], { total: 0 }), period: { start: null, end: null, calendarDays: 0 } };
  const observations = { ...result(aging, stock()), ...result(order, { asOf: published, current }) };
  const saved = store.updateRun(trial.id, buildPackageReport(manifest, observations));
  assert.equal(saved.state, 'partial');
  assert.deepEqual(saved.steps.map(step => step.state), ['done', 'failed']);
  assert.deepEqual(saved.report.blocks[0].rows, [['123456789012345678.12345']]);
  assert.deepEqual(saved.report.blocks[3].rows, [[null]]);
  assert.equal(store.view().packages[0].versions[0].trialRunId, null);
});

test('daily current snapshots use yesterday in Shanghai and require both observed dates', () => {
  const warning = '本次读取的快照早于昨天';
  const manifest = example('inventory-aging');
  const snapshot = stock('22');
  snapshot.completeness = 'complete';
  snapshot.buckets = [snapshot.buckets[0]];
  const fetchedAt = '2026-12-25T16:05:00Z';
  for (const [asOf, readAt, expected] of [
    ['2026-12-25', fetchedAt, 'observed'],
    ['2026-12-24T16:00:00Z', fetchedAt, 'observed'],
    ['2026-12-25T00:01:00+09:00', fetchedAt, 'delayed'],
    ['2026-12-18', fetchedAt, 'delayed'],
    ['2026-12-24', '2026-12-25T15:59:59Z', 'observed'],
    [null, fetchedAt, 'observed'],
    ['2026-12-18T03:00:00', fetchedAt, 'observed'],
    ['2026-12-18', null, 'observed'],
  ]) {
    const data = result(manifest, { ...snapshot, asOf }, readAt);
    const report = buildPackageReport(manifest, data);
    assert.equal(report.sources[0].availability, expected);
    assert.equal(report.gaps.includes(warning), expected === 'delayed');
    assert.equal(report.report.blocks[0].gaps.includes(warning), expected === 'delayed');
    assert.equal(report.steps[0].state, 'done');
    assert.equal(report.steps[0].error, null);
    assert.deepEqual(report.report.blocks[0].rows, [['22']]);
    assert(!Object.hasOwn(report.report.blocks[1], 'partialDays'));
  }
});

test('freshness warning applies to the other current snapshots and leaves date-filtered charts alone', () => {
  const warning = '本次读取的快照早于昨天';
  const asOf = '2026-12-18';
  const fetchedAt = '2026-12-26T02:00:00Z';
  for (const [id, field, row] of [
    ['domestic_inventory_skus', 'rows[].warehouseCount', { warehouseCount: 2 }],
    ['after_sales_buyer_voice', 'rows[].ncxRate', { ncxRate: '1.2' }],
  ]) {
    const manifest = {
      ...example('inventory-aging'), inputs: [], steps: [{
        id: 'snapshot', title: '当前快照', dataset: { id, version: 1 }, params: {}, fields: [field],
      }],
      blocks: [{ type: 'table', title: '报告', stepId: 'snapshot', fields: [field] }],
    };
    const report = buildPackageReport(manifest, result(manifest, { asOf, rows: [row] }, fetchedAt));
    assert.equal(report.sources[0].availability, 'delayed');
    assert(report.gaps.includes(warning));
  }
  const order = example('order-time');
  order.inputs = [];
  order.steps[0].params = { periodMode: 'month', from: '2024-01', to: '2024-01' };
  const current = orders([2, 1]);
  current.period.calendarDays = 5;
  const historical = buildPackageReport(order, result(order, { asOf, current }, fetchedAt));
  assert.equal(historical.sources[0].availability, 'observed');
  assert(!historical.gaps.includes(warning));
  assert(!Object.hasOwn(historical.report.blocks[1], 'partialDays'));
});

test('a delayed trial still qualifies and saved freshness follows the latest current snapshot read', t => {
  const store = createPackageStore({ packagesDirectory: directory(t) });
  const manifest = example('inventory-aging');
  const warning = '本次读取的快照早于昨天';
  const fetchedAt = '2026-12-26T02:00:00Z';
  const snapshot = stock('22');
  snapshot.completeness = 'complete';
  snapshot.buckets = [snapshot.buckets[0]];
  const render = asOf => buildPackageReport(manifest, result(manifest, { ...snapshot, asOf }, fetchedAt));
  const revision = () => store.view().revision;
  const trial = () => store.admit(manifest.id, { mode: 'trial', version: 1, revision: revision(), inputs: {} }).run;
  store.saveDraft({ revision: revision(), manifest });
  store.updateRun(trial().id, render('2026-12-25'));
  const stale = trial();
  const saved = store.updateRun(stale.id, render('2026-12-18'));
  assert.equal(saved.state, 'done');
  assert.equal(saved.error, null);
  assert(saved.report.limits.includes(warning));
  assert.equal(saved.report.blocks[0].asOf, '2026-12-18');
  assert.deepEqual(store.sourceObservations(), [{ id: 'inventory_aging', version: 1, asOf: '2026-12-18', availability: 'delayed' }]);
  const version = store.view().packages[0].versions[0];
  assert.deepEqual(version.delayed, ['inventory_aging@1']);
  assert.equal(version.trialRunId, stale.id);
  store.enable(manifest.id, { revision: revision(), version: 1, trialRunId: stale.id, acceptAdded: true });

  const normal = store.admit(manifest.id, { mode: 'run', version: 1, inputs: {} }).run;
  store.updateRun(normal.id, render('2026-12-25'));
  assert.deepEqual(store.view().packages[0].versions[0].delayed, []);
  assert.equal(store.sourceObservations()[0].availability, 'observed');
  assert(store.getRun(stale.id).gaps.includes(warning));
});

test('an open-ended age bucket stays complete and daily scope IDs are projected only as IDs', () => {
  const aging = example('inventory-aging');
  const allActual = stock();
  allActual.buckets = [allActual.buckets[2]];
  allActual.completeness = 'complete';
  allActual.missingEvidence = true;
  const ageReport = buildPackageReport(aging, result(aging, allActual));
  assert.equal(ageReport.state, 'done');
  assert.equal(ageReport.report.blocks[2].rows[0][2], '无上限');

  const discovery = {
    ...aging, inputs: [], steps: [{
      id: 'scope', title: '数据范围', dataset: { id: 'buyer_voice_daily', version: 1 },
      params: { mode: 'scopes', sourceAccount: 'Account-1' },
      fields: ['rows[].scopeId'],
    }],
    blocks: [{ type: 'table', title: '数据范围', stepId: 'scope', fields: ['rows[].scopeId'] }],
  };
  const scopeId = 'AB09'.repeat(16);
  const data = result(discovery, { rows: [{ scopeId }, { scopeId: 'invalid' }] });
  assert.deepEqual(buildPackageReport(discovery, data).report.blocks[0].rows, [[scopeId], [null]]);
  const redacted = buildPackageReport(discovery, data, { secrets: [scopeId] });
  assert.deepEqual(redacted.report.blocks[0].rows, [[null], [null]]);
  assert.equal(redacted.state, 'failed');
});

test('draft CAS, trial supersession, permission changes and rollback keep admitted versions pinned', t => {
  const path = directory(t);
  const store = createPackageStore({ settingsDirectory: path });
  const manifest = example('inventory-aging');
  const revision = () => store.view().revision;
  const trial = (version, rev = revision()) =>
    store.admit(manifest.id, { mode: 'trial', version, revision: rev, inputs: {} }).run;
  const enable = (version, trialRunId) =>
    store.enable(manifest.id, { revision: revision(), version, trialRunId, acceptAdded: true });

  assert.equal(store.view().management, 'login');
  assert.equal(store.preview(manifest).version.added.length, 1);
  assert.equal(existsSync(join(path, 'packages')), false);
  store.saveDraft({ revision: 0, manifest });
  assert.throws(() => store.saveDraft({ revision: 0, manifest }), conflict);
  assert.throws(() => store.saveDraft({ revision: revision(), manifest }), { code: 'packageVersionExists' });
  const oldRevision = revision();
  const oldTrial = trial(1);
  assert.throws(() => trial(1, oldRevision), conflict);
  const latest = trial(1);
  const patch = buildPackageReport(manifest, result(manifest, stock()));
  store.updateRun(oldTrial.id, patch);
  assert.throws(() => enable(1, oldTrial.id), { code: 'packageTrialRequired' });
  store.updateRun(latest.id, patch);
  enable(1, latest.id);

  const pinned = store.admit(manifest.id, { mode: 'run', version: 1, inputs: {}, queuePosition: 2 });
  const newer = structuredClone(manifest);
  newer.version = 2;
  newer.steps[0].fields.push('summary.over90Ratio');
  newer.steps[0].params.region = 'EU';
  const changed = store.saveDraft({ revision: revision(), manifest: newer }).packages[0].versions[0];
  assert.equal(changed.added.length, 1);
  assert.equal(changed.removed.length, 1);
  assert.match(changed.added[0], /summary\.over90Ratio/);
  assert.match(changed.added[0], /"region":"EU"/);
  assert.throws(() => store.rollback(manifest.id, { revision: revision(), version: 2, acceptAdded: true }),
    { code: 'packageRollbackUnavailable' });
  const upgrade = trial(2);
  store.updateRun(upgrade.id, buildPackageReport(newer, result(newer, stock())));
  enable(2, upgrade.id);
  assert.equal(pinned.manifest.version, 1);
  assert.equal(store.getRun(pinned.run.id).version, 1);
  assert.equal(store.getRun(pinned.run.id).queuePosition, 2);
  assert.throws(() => store.admit(manifest.id, { mode: 'run', version: 1, inputs: {} }), { code: 'packageInactive' });

  store.disable(manifest.id, { revision: revision() });
  assert.equal(store.view().packages[0].activeVersion, null);
  store.rollback(manifest.id, { revision: revision(), version: 1, acceptAdded: true });
  assert.equal(store.view().packages[0].activeVersion, 1);
  const reopened = createPackageStore({ settingsDirectory: path });
  assert.equal(reopened.getRun(pinned.run.id).state, 'interrupted');
  assert.equal(reopened.getRun(pinned.run.id).steps[0].state, 'skipped');
  assert.equal(reopened.updateRun(pinned.run.id, patch).state, 'interrupted');
  assert.equal(reopened.listRuns().length, 1);
  assert.equal(reopened.getRun(latest.id).report.blocks[0].rows[0][0], '123456789012345678.12345');
  assert.equal(existsSync(join(path, 'settings.json')), false);
  if (process.platform !== 'win32') {
    assert.equal(statSync(join(path, 'packages')).mode & 0o777, 0o700);
    assert.equal(statSync(join(path, 'packages', 'index.json')).mode & 0o777, 0o600);
  }
});

test('unconfigured store serves read-only templates and saved reports omit raw data and known secrets', t => {
  const readOnly = createPackageStore();
  const manifest = example('inventory-aging');
  assert.equal(readOnly.view().writable, false);
  assert.equal(readOnly.view().management, 'unavailable');
  assert.equal(readOnly.view().examples.length, 2);
  readOnly.view().examples[0].title = 'changed';
  assert.equal(readOnly.view().examples[0].title, manifest.title);
  assert.throws(() => readOnly.saveDraft({ revision: 0, manifest }), { code: 'packagesUnavailable' });

  const path = directory(t);
  const store = createPackageStore({ packagesDirectory: path });
  const secrets = [sampleSecret];
  assert.throws(() => store.preview({ ...manifest, description: sampleSecret }, { secrets }), { code: 'invalidInputs' });
  store.saveDraft({ revision: 0, manifest });
  const trial = store.admit(manifest.id, { mode: 'trial', revision: 1, version: 1, inputs: {} }).run;
  const patch = buildPackageReport(manifest, result(manifest, { ...stock(), raw: 'not-a-selected-field' }), { secrets });
  patch.report.blocks[0].columns[0] = sampleSecret;
  patch.report.blocks[1].rows[0][0] = sampleSecret;
  patch.report.blocks[0].raw = 'not-a-selected-field';
  patch.steps[0].error = sampleSecret;
  patch.gaps = [sampleSecret];
  store.updateRun(trial.id, patch, { secrets });
  const saved = readFileSync(join(path, 'index.json'), 'utf8');
  assert(!saved.includes(sampleSecret));
  assert(!saved.includes('not-a-selected-field'));
  assert.equal(store.getRun(trial.id).report.blocks[1].rows[0][0], null);
  assert.equal(store.getRun(trial.id).steps[0].error, null);
});
