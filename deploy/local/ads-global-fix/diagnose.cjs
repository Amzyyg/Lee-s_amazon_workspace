'use strict';
// Local app only. One immutable judge submission, one exact observed term, at most two provider columns; no retry.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const dir = path.join(process.env.PI_SCRATCH_DIR, 'ads-fix-activation');
const base = 'http://127.0.0.1:5174/api';
const scope = { marketId: '27', campaignId: '73198764879159', startDate: '2026-11-01', endDate: '2026-11-01', adGroupId: '402452333283425', asin: 'B0FWR3LSTR' };
const term = 'b0dnk1tn9n';
const save = (name, value, flag = 'w') => fs.writeFileSync(path.join(dir, name), JSON.stringify(value, null, 2), { flag });
const load = name => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
async function request(route, query, body) {
  const url = new URL(base + route);
  for (const [key, value] of Object.entries(query ?? {})) if (value != null) {
    if (Array.isArray(value)) value.forEach(v => url.searchParams.append(key, v));
    else url.searchParams.set(key, String(value));
  }
  const started = Date.now();
  const response = await fetch(url, { method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(body ? 125000 : 60000), headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const json = await response.json();
  return { status: response.status, elapsedMs: Date.now() - started, json };
}
function identity(json, body) {
  assert.equal(json.model.credentialId, body.credentialId);
  assert.equal(json.asin.selected, body.asin);
  for (const key of ['marketId','campaignId','startDate','endDate','adGroupId']) assert.equal(json.scope[key], body[key]);
  assert.deepEqual(json.terms.map(t => t.term), body.terms);
}
async function main() {
  const step = process.argv[2];
  if (step === 'global') {
    const query = { adType: 'SP', campaignState: 'enabled', targetingMode: 'manual', startDate: '2026-11-03', endDate: '2026-11-03', siteIds: ['27'], displayCurrency: 'original', page: 1, pageSize: 1, sort: { field: 'cost', direction: 'desc' } };
    const campaigns = await request('/ads/campaigns/query', null, query);
    save('global-campaign.json', campaigns); assert.equal(campaigns.status, 200);
    const campaign = campaigns.json.rows[0].identity;
    const route = `/ads/campaigns/${campaign.marketId}/${campaign.campaignId}/global`;
    const globalQuery = { startDate: query.startDate, endDate: query.endDate, displayCurrency: 'original', mode: 'campaignKeywords', page: 1, pageSize: 25 };
    const all = await request(route, globalQuery);
    save('global-keywords.json', { query: globalQuery, response: all }); assert.equal(all.status, 200);
    assert.equal(all.json.item.relatedScope.state, 'resolved', 'Sample must have an unambiguous ASIN');
    const current = all.json.item.keywords.find(k => k.current.metrics.impressions.value !== null)?.current;
    assert.ok(current?.targetId, 'A measured keyword identity is required');
    const drillQuery = { ...globalQuery, mode: 'keyword', adGroupId: current.adGroupId, targetId: current.targetId };
    const drill = await request(route, drillQuery);
    save('global-drill.json', { marketId: campaign.marketId, campaignId: campaign.campaignId, query: drillQuery, response: drill }); assert.equal(drill.status, 200);
    const measured = drill.json.item.matches.flatMap(m => m.details).find(d => d.metrics.impressions.value !== null);
    assert.ok(measured, 'A measured related detail is required');
    for (const row of [drill.json.item.current, measured]) {
      for (const metric of ['impressions','clicks','cost','adSales','adOrders']) assert.notEqual(row.metrics[metric].value, null, metric);
    }
    const result = { campaignId: campaign.campaignId, keyword: current.text, targetId: current.targetId, current: drill.json.item.current.metrics, related: measured.metrics, matchKinds: drill.json.item.matches.filter(m => m.recordCount > 0).map(m => m.matchKind), totalTerms: drill.json.item.totalTerms, status: 'passed' };
    save('global-verified.json', result); console.log(JSON.stringify(result)); return;
  }
  if (step === 'preflight') {
    const options = await request('/ads/jev/options', scope);
    assert.equal(options.status, 200); assert.equal(options.json.available, true);
    const defaults = options.json.models.filter(m => m.selectedByDefault);
    assert.equal(defaults.length, 1, 'One explicit default provider is required');
    const model = defaults[0];
    const body = { ...scope, targetFamily: null, targetId: null, credentialId: model.credentialId, terms: [term] };
    const lookup = await request('/ads/jev/lookup', body);
    assert.equal(lookup.status, 200); identity(lookup.json, body);
    assert.ok(lookup.json.product.titles.length > 0);
    const global = await request(`/ads/campaigns/${scope.marketId}/${scope.campaignId}/global`, { startDate: scope.startDate, endDate: scope.endDate, asin: scope.asin, mode: 'campaignKeywords', page: 1, pageSize: 25, displayCurrency: 'original' });
    save('preflight.json', { at: new Date().toISOString(), model, body, options, lookup, global });
    console.log(JSON.stringify({ step, model, sample: body, lookupStatus: lookup.status, cache: lookup.json.terms.map(t => ({ term: t.term, semantic: t.semantic.status, data: t.data.status })), globalStatus: global.status, keywordCount: global.json.item?.totalKeywords, keyword: global.json.item?.keywords?.[0]?.current }));
    return;
  }
  const before = load('preflight.json');
  if (step === 'judge') {
    assert.ok(Date.now() - Date.parse(before.at) < 30 * 60 * 1000, 'Preflight expired');
    save('judge-started.json', { at: new Date().toISOString(), maxProviderCalls: 2, body: before.body, model: before.model, noRetry: true }, 'wx');
    let response;
    try { response = await request('/ads/jev/judge', null, before.body); }
    catch (error) { save('judge-uncertain.json', { at: new Date().toISOString(), code: error.name, submitted: true, noRetry: true }); throw new Error('JUDGE_OUTCOME_UNCERTAIN_NO_RETRY'); }
    save('judge-response.json', response);
    if (response.status === 200) identity(response.json, before.body);
    console.log(JSON.stringify({ step, status: response.status, elapsedMs: response.elapsedMs, partial: response.json.partial, persisted: response.json.persisted, failedCodes: response.json.failedCodes, terms: response.json.terms?.map(t => ({ term: t.term, semantic: t.semantic, data: t.data })), fee: response.json.fee, code: response.json.code, reason: response.json.reason }));
    return;
  }
  if (step === 'postcheck') {
    const after = await request('/ads/jev/lookup', before.body);
    assert.equal(after.status, 200); identity(after.json, before.body);
    save('postcheck.json', after);
    console.log(JSON.stringify({ step, status: after.status, terms: after.json.terms.map(t => ({ term: t.term, semantic: t.semantic.status, data: t.data.status, semanticId: t.semantic.resultId, dataId: t.data.resultId })) }));
    return;
  }
  throw new Error('Unknown step');
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
