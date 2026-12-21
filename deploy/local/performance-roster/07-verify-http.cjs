'use strict';

// STEP 07 PERFORMANCE ROSTER: READ-ONLY local HTTP verification on 127.0.0.1:5080.
// Reads LocalPreview.Key internally from private/backend.local.json; never prints, logs or saves any secret.
// Performs ONLY GET requests; writes sanitized summary receipt to tmp/performance-roster-activation/07-verify-http.json.

const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../../..');
const configPath = path.join(root, 'private/backend.local.json');
const receiptDir = path.join(root, 'tmp/performance-roster-activation');
const receiptPath = path.join(receiptDir, '07-verify-http.json');
const baseUrl = 'http://127.0.0.1:5080';

const EXPECTED_AUDIT_ACTIONS = [
  'personCreated', 'personUpdated', 'sourceIdentityAdded', 'sourceIdentityEnded',
  'rosterChanged', 'targetsSaved', 'transferOut', 'transferIn',
  'quarterRosterAdded', 'quarterRosterRemoved', 'quarterRosterRestored',
];

async function getJson(relPath, headers) {
  const res = await fetch(baseUrl + relPath, {
    method: 'GET',
    headers,
    signal: AbortSignal.timeout(25000),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, json };
}

async function main() {
  fs.mkdirSync(receiptDir, { recursive: true });
  if (!fs.existsSync(configPath)) {
    throw new Error('PRIVATE_CONFIG_MISSING');
  }
  const cfg = JSON.parse(fs.readFileSync(configPath, 'utf8').replace(/^\uFEFF/, ''));
  const localKey = cfg && cfg.LocalPreview && cfg.LocalPreview.Key;
  if (typeof localKey !== 'string' || !localKey) {
    throw new Error('LOCAL_PREVIEW_KEY_MISSING');
  }

  const internalHeaders = {
    'X-Yfn-Local-Key': localKey,
    'X-Yfn-Internal-Service': 'agent',
    'Accept': 'application/json',
  };

  const failures = [];
  const endpoints = {};

  const health = await getJson('/api/health', { Accept: 'application/json' });
  endpoints.health = { status: health.status, body: health.json };
  if (health.status !== 200 || !health.json || health.json.status !== 'ok') {
    failures.push('HEALTH_FAILED');
  }

  const sheet = await getJson('/api/performance-goals/quarter-sheet?year=2026&quarter=4', internalHeaders);
  endpoints.quarterSheetQ4 = { status: sheet.status };
  if (sheet.status !== 200 || !sheet.json) {
    failures.push(`QUARTER_SHEET_HTTP_${sheet.status}`);
  } else {
    const r = sheet.json.roster;
    if (!r || typeof r.rosterRevision !== 'string' || !r.rosterRevision.startsWith('seed/2026/4')) {
      failures.push('QUARTER_SHEET_ROSTER_REVISION');
    }
    if (!r || !Array.isArray(r.active) || !Array.isArray(r.removed) || !Array.isArray(r.candidates)) {
      failures.push('QUARTER_SHEET_ROSTER_ARRAYS');
    }
    if (!Array.isArray(sheet.json.rows) || !Array.isArray(sheet.json.availableRows)) {
      failures.push('QUARTER_SHEET_ROWS');
    }
    if (r && Array.isArray(r.active) && Array.isArray(sheet.json.rows) && r.active.length !== sheet.json.rows.length) {
      failures.push('QUARTER_SHEET_ACTIVE_ROW_MISMATCH');
    }
    endpoints.quarterSheetQ4.summary = {
      rosterRevision: r && r.rosterRevision,
      activeCount: r && Array.isArray(r.active) ? r.active.length : null,
      removedCount: r && Array.isArray(r.removed) ? r.removed.length : null,
      candidatesCount: r && Array.isArray(r.candidates) ? r.candidates.length : null,
      activeNames: r && Array.isArray(r.active) ? r.active.map(x => ({ operator: x.operator, listingCount: x.listingCount })) : [],
      candidates: r && Array.isArray(r.candidates) ? r.candidates.map(x => ({ operator: x.operator, listingCount: x.listingCount, isNew: x.isNew })) : [],
      rowsCount: Array.isArray(sheet.json.rows) ? sheet.json.rows.length : null,
      availableRowsCount: Array.isArray(sheet.json.availableRows) ? sheet.json.availableRows.length : null,
    };
  }

  const ovQ4 = await getJson('/api/performance-goals/overview?mode=quarter&year=2026&quarter=4', internalHeaders);
  endpoints.overviewQ4 = { status: ovQ4.status };
  if (ovQ4.status !== 200 || !ovQ4.json) {
    failures.push(`OVERVIEW_Q4_HTTP_${ovQ4.status}`);
  } else {
    if (!Array.isArray(ovQ4.json.rosters) || ovQ4.json.rosters.length !== 1) {
      failures.push('OVERVIEW_Q4_ROSTERS_LEN');
    }
    if (!Number.isInteger(ovQ4.json.listingCount)) {
      failures.push('OVERVIEW_Q4_LISTING_COUNT');
    }
    endpoints.overviewQ4.summary = {
      period: ovQ4.json.period,
      listingCount: ovQ4.json.listingCount,
      rosterRevisions: Array.isArray(ovQ4.json.rosters) ? ovQ4.json.rosters.map(x => x.rosterRevision) : null,
      teamSales: ovQ4.json.team && ovQ4.json.team.sales,
      teamProfit: ovQ4.json.team && ovQ4.json.team.profit,
      operators: Array.isArray(ovQ4.json.operators) ? ovQ4.json.operators.map(o => ({
        operator: o.operator,
        isUnassigned: o.isUnassigned,
        listingCount: o.listingCount,
        salesActual: o.totals && o.totals.sales && o.totals.sales.actual,
        salesKnownActual: o.totals && o.totals.sales && o.totals.sales.knownActual,
        salesActualState: o.totals && o.totals.sales && o.totals.sales.actualState,
        salesTarget: o.totals && o.totals.sales && o.totals.sales.target,
        profitActual: o.totals && o.totals.profit && o.totals.profit.actual,
        profitKnownActual: o.totals && o.totals.profit && o.totals.profit.knownActual,
        profitTarget: o.totals && o.totals.profit && o.totals.profit.target,
      })) : [],
      warnings: ovQ4.json.warnings,
    };
  }

  const ovM12 = await getJson('/api/performance-goals/overview?mode=month&year=2026&month=12', internalHeaders);
  endpoints.overviewM12 = { status: ovM12.status };
  if (ovM12.status !== 200 || !ovM12.json) {
    failures.push(`OVERVIEW_M12_HTTP_${ovM12.status}`);
  } else {
    endpoints.overviewM12.summary = {
      period: ovM12.json.period,
      listingCount: ovM12.json.listingCount,
      teamSales: ovM12.json.team && ovM12.json.team.sales,
      teamProfit: ovM12.json.team && ovM12.json.team.profit,
      operatorKeys: Array.isArray(ovM12.json.operators) ? ovM12.json.operators.map(o => o.operator) : [],
    };
  }

  const ovY = await getJson('/api/performance-goals/overview?mode=year&year=2026', internalHeaders);
  endpoints.overviewY2026 = { status: ovY.status };
  if (ovY.status !== 200 || !ovY.json) {
    failures.push(`OVERVIEW_Y2026_HTTP_${ovY.status}`);
  } else {
    if (!Array.isArray(ovY.json.rosters) || ovY.json.rosters.length !== 4) {
      failures.push('OVERVIEW_Y2026_ROSTERS_LEN');
    }
    endpoints.overviewY2026.summary = {
      listingCount: ovY.json.listingCount,
      rosterRevisions: Array.isArray(ovY.json.rosters) ? ovY.json.rosters.map(x => x.rosterRevision) : null,
      operatorCount: Array.isArray(ovY.json.operators) ? ovY.json.operators.length : null,
    };
  }

  const audit = await getJson('/api/performance-goals/audit?limit=5&offset=0', internalHeaders);
  endpoints.audit = { status: audit.status };
  if (audit.status !== 200 || !audit.json) {
    failures.push(`AUDIT_HTTP_${audit.status}`);
  } else {
    const acts = Array.isArray(audit.json.actions) ? audit.json.actions : [];
    for (const a of EXPECTED_AUDIT_ACTIONS) {
      if (!acts.includes(a)) failures.push(`AUDIT_ACTION_MISSING:${a}`);
    }
    endpoints.audit.summary = {
      actionCount: acts.length,
      rowCount: Array.isArray(audit.json.rows) ? audit.json.rows.length : null,
    };
  }

  const opsMonthly = await getJson('/api/operations/overview/monthly?month=2026-12', internalHeaders);
  endpoints.operationsMonthly = { status: opsMonthly.status };
  if (opsMonthly.status !== 200 || !opsMonthly.json) {
    failures.push(`OPERATIONS_MONTHLY_HTTP_${opsMonthly.status}`);
  } else {
    endpoints.operationsMonthly.summary = {
      filters: opsMonthly.json.filters,
      dataStatus: opsMonthly.json.dataStatus,
      actualRange: opsMonthly.json.actualRange,
      overall: opsMonthly.json.overall,
      operators: Array.isArray(opsMonthly.json.operators) ? opsMonthly.json.operators.map(o => ({
        id: o.id,
        name: o.name,
        sales: o.sales,
        salesTarget: o.salesTarget,
        netProfit: o.netProfit,
        netProfitTarget: o.netProfitTarget,
      })) : [],
      warnings: opsMonthly.json.warnings,
    };
  }

  const out = {
    at: new Date().toISOString(),
    phase: 'performance-roster 07 local http verify',
    ok: failures.length === 0,
    failures,
    endpoints,
    effects: 'read-only GET probes against 127.0.0.1:5080; no PUT/POST/PATCH/DELETE, no secret exposed',
  };
  fs.writeFileSync(receiptPath, JSON.stringify(out, null, 2) + '\n', 'utf8');
  console.log(JSON.stringify({
    ok: out.ok,
    failures: out.failures,
    quarterSheetRevision: endpoints.quarterSheetQ4.summary && endpoints.quarterSheetQ4.summary.rosterRevision,
    activeCount: endpoints.quarterSheetQ4.summary && endpoints.quarterSheetQ4.summary.activeCount,
    overviewQ4ListingCount: endpoints.overviewQ4.summary && endpoints.overviewQ4.summary.listingCount,
    opsMonthlyOperatorCount: endpoints.operationsMonthly.summary && endpoints.operationsMonthly.summary.operators.length,
    receipt: 'tmp/performance-roster-activation/07-verify-http.json',
  }));
  if (!out.ok) process.exitCode = 1;
}

main().catch(err => {
  const code = /^[A-Z0-9_:]+$/.test(String(err && err.message)) ? err.message : 'HTTP_VERIFY_ERROR';
  console.error(JSON.stringify({ ok: false, code, name: err && err.name }));
  process.exitCode = 1;
});
