// One-off helper that rewrote FEATURE_CHECKLIST.md with honest implementation statuses.
// Kept for traceability: the mapping below is the single source for the FE and "Offline evidence" columns.
// Usage: node tests/tools/update-checklist.mjs   (reads and rewrites FEATURE_CHECKLIST.md in the workspace root)
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const file = join(root, 'FEATURE_CHECKLIST.md')

// ---- evidence (offline synthetic tests) ----
const T = {
  dat: 'tests/dataExplorer.test.ts',
  adv: 'tests/advertising.test.ts',
  codec: 'tests/codecs.test.ts',
  sel: 'tests/termSelection.test.ts',
  sales: 'tests/sales.test.ts',
  lst: 'tests/listingsShops.test.ts',
  col: 'tests/collection.test.ts',
  val: 'tests/validate.test.ts',
  http: 'tests/http.test.ts',
  req: 'tests/useRequest.test.ts',
  util: 'tests/utils.test.ts',
}

// [status, evidence, note]
const B = (note = '') => ['BUILT', '-', note]
const BT = (evidence, note = '') => ['BUILT+TESTED', evidence, note]
const P = (evidence, note) => ['PARTIAL', evidence, note]

const rows = {
  'F-DAT-01': BT(T.dat, 'adapter sends text/layer only'),
  'F-DAT-02': B('schema table; adapter parse not covered by a test'),
  'F-DAT-03': BT(T.dat),
  'F-DAT-04': BT(T.dat, 'ordering rule + as-of parsed'),
  'F-DAT-05': B('Re-query re-reads catalog/metadata/schema/preview only'),
  'F-DAT-06': P(T.dat, 'LCR-2 pending: no visible notice when dataset metadata fails to load'),
  'F-DAT-07': BT(T.dat, 'cell parser'),
  'F-DAT-08': BT(T.dat, 'six states, consistency enforced'),
  'F-DAT-09': BT(`${T.dat}, ${T.http}`, 'non-allowlisted dataset rejected; no free-form input exists'),
  'F-DAT-10': BT(T.dat, 'unknown layer rejected'),
  'F-DAT-11': BT(T.dat, 'truncated full value rejected'),

  'F-ADV-01': B('options adapter; not covered by a test'),
  'F-ADV-02': BT(T.codec),
  'F-ADV-03': BT(`${T.codec}, ${T.util}`, 'draft/applied composable itself not covered (needs router)'),
  'F-ADV-04': BT(T.adv, 'totals/count/echo are separate; agreement is server-owned'),
  'F-ADV-05': BT(T.codec),
  'F-ADV-06': BT(T.adv),
  'F-ADV-07': B('server-owned: last-known budget, once per campaign; client only displays envelope totals'),
  'F-ADV-08': B('shares displayed from the server'),
  'F-ADV-09': BT(T.adv, 'client never computes ratios; totals come from the envelope'),
  'F-ADV-10': BT(T.adv),
  'F-ADV-11': BT(T.adv, 'state code and delivery status separate; unknown stays null'),
  'F-ADV-12': B('flat view'),
  'F-ADV-13': B('six fixed categories'),
  'F-ADV-14': B('per-group request, retry, pager; component logic not covered by a test'),
  'F-ADV-15': B('usage evidence panel and drawer'),
  'F-ADV-16': BT(`${T.adv}, ${T.val}`),
  'F-ADV-17': BT(`${T.adv}, ${T.val}`, 'missing vs zero baseline enforced at parse'),
  'F-ADV-18': BT(T.util, 'trend axis/gap binding'),
  'F-ADV-19': P(`${T.util}, ${T.codec}`, 'LCR-3 pending: no notice when the previous period cannot be aligned and is not drawn'),
  'F-ADV-20': BT(T.adv, 'durable address; request carries only market, campaign, dates'),
  'F-ADV-21': BT(T.adv),
  'F-ADV-22': B('overview/trend tab'),
  'F-ADV-23': B('ad groups subset'),
  'F-ADV-24': BT(T.adv),
  'F-ADV-25': B('keywords subset'),
  'F-ADV-26': B('targets subset'),
  'F-ADV-27': B('search terms subset'),
  'F-ADV-28': B('placements subset; never summed (notice always shown)'),
  'F-ADV-29': BT(T.adv, 'IDs only; option list reports partial loads'),
  'F-ADV-30': BT(T.adv),
  'F-ADV-31': BT(T.adv, 'parent override provenance parsed'),
  'F-ADV-32': BT(T.adv),
  'F-ADV-33': BT(T.sel, 'keyword search UI not covered by a test'),
  'F-ADV-34': BT(T.adv, 'related summary parsed'),
  'F-ADV-35': BT(T.adv),
  'F-ADV-36': BT(T.sel),
  'F-ADV-37': BT(`${T.adv}, ${T.util}`),
  'F-ADV-38': BT(T.sel),
  'F-ADV-39': BT(T.util),
  'F-ADV-40': BT(`${T.sel}, ${T.util}`),
  'F-ADV-41': BT(T.adv, 'queryCompare; waits for server capability'),
  'F-ADV-42': BT(T.adv, 'singleSearchTermRemoval; waits for server capability'),
  'F-ADV-43': BT(`${T.adv}, ${T.sel}`, 'batchSearchTermRemoval; waits for server capability'),
  'F-ADV-44': BT(`${T.adv}, ${T.sel}`, 'batchTargetRemoval; waits for server capability'),
  'F-ADV-45': BT(T.adv),
  'F-ADV-46': BT(T.adv, 'contract has no mutation fields'),
  'F-ADV-47': BT(T.adv, 'non what-if result rejected'),
  'F-ADV-48': BT(T.sel, 'keyboard handling is in components and not covered by a test'),
  'F-ADV-49': BT(T.adv, 'HTTP 501/503 mapped to unavailable; gate component not covered'),
  'F-ADV-50': B('12 adapter functions in src/api/advertising.ts; 8 exercised by tests'),

  'F-SAL-01': BT(T.sales),
  'F-SAL-02': BT(`${T.sales}, ${T.util}`),
  'F-SAL-03': BT(T.sales),
  'F-SAL-04': BT(T.sales, 'totals per currency separate from rows'),
  'F-SAL-05': BT(`${T.util}, ${T.sales}`, 'stale rule + unavailable; loading/retry are in DataState (not covered)'),
  'F-SAL-06': BT(T.sales),
  'F-SAL-07': BT(T.sales),
  'F-SAL-08': BT(T.sales, 'organic orders may be negative'),
  'F-SAL-09': B('displayed from the server'),
  'F-SAL-10': B('displayed from the server'),
  'F-SAL-11': B('displayed from the server'),
  'F-SAL-12': BT(T.sales, 'unknown returns stay unknown'),
  'F-SAL-13': BT(T.sales, 'rows, coverage and envelope must name the requested source'),
  'F-SAL-14': BT(T.sales),

  'F-LST-01': BT(T.lst, 'unsupported filters are disabled via options (DQ-04)'),
  'F-LST-02': BT(T.lst),
  'F-LST-03': BT(T.lst, 'group detail loaded on demand'),
  'F-LST-04': BT(T.lst),
  'F-LST-05': B('attributes displayed'),
  'F-LST-06': B('price, fees, stock displayed'),
  'F-LST-07': B('dimensions with units'),
  'F-LST-08': B('7/15/30-day averages'),
  'F-LST-09': B('rating and review count'),
  'F-LST-10': BT(T.lst, 'missing stays null'),
  'F-LST-11': BT(T.lst, 'snapshot date shown; never summed'),
  'F-LST-12': B('no create/edit control or write endpoint exists'),
  'F-LST-13': BT(T.lst),

  'F-SHP-01': BT(T.lst),
  'F-SHP-02': BT(T.lst),
  'F-SHP-03': BT(T.lst),
  'F-SHP-04': B('copy buttons and copy-all TSV'),
  'F-SHP-05': B('inspector keyed by shopId:siteId'),
  'F-SHP-06': B('no create/edit/authorization control exists'),

  'F-COL-01': B('Re-query vs collection are separate labels and calls'),
  'F-COL-02': BT(T.col, 'start disabled until the parent enables it'),
  'F-COL-03': BT(T.col, 'start disabled until the parent enables it'),
  'F-COL-04': BT(T.col, 'start disabled until the parent enables it'),
  'F-COL-05': BT(T.col, 'request body is only capabilityKey'),
  'F-COL-06': B('lifecycle, progress, times, errors displayed'),
  'F-COL-07': BT(T.col, 'active blocks restart; network/timeout = unconfirmed, re-checked'),
  'F-COL-08': BT(T.col, 'server reason shown'),
  'F-COL-09': B('collection copy never describes an ERP change'),
  'F-COL-10': BT(T.col, 'disabled with visible reason'),

  'F-XC-01': B('only POSTs: read-only query endpoints, read-only simulations, and the fixed collection start'),
  'F-XC-02': BT(T.http, 'no mock path; synthetic values exist only under tests/'),
  'F-XC-03': BT(T.val),
  'F-XC-04': BT(T.http),
  'F-XC-05': BT(T.req),
  'F-XC-06': BT(T.http),
  'F-XC-07': BT(T.val),
  'F-XC-08': B('grain, currency, dates carried on envelopes'),
  'F-XC-09': BT(T.val, 'strict queryEcho, no client fallback'),
  'F-XC-10': BT(`${T.adv}, ${T.sales}`),
  'F-XC-11': B('absent keys render as "Not provided"; gaps are not zero'),
  'F-XC-12': P('-', 'LCR-1 pending: TotalsStrip renders nothing when totals are absent'),
  'F-XC-13': B('ECharts only (EChart.vue); no dependency added'),
  'F-XC-14': B('English strings via i18n/en.ts'),
  'F-XC-15': BT('tests/run.mjs', 'offline runner; synthetic values only'),
}

const BE_NOTE = {
  // Backend/data readiness is unchanged by this delivery: no real service was contacted.
}
void BE_NOTE

let text = readFileSync(file, 'utf8').replace(/\r\n/g, '\n')
const lines = text.split('\n')
const out = []
const counts = { 'BUILT+TESTED': 0, BUILT: 0, PARTIAL: 0 }
let inCapTable = false
for (const line of lines) {
  if (/^\| ID \| Capability \| Acceptance \| FE \| BE\/Data \|$/.test(line)) {
    out.push('| ID | Capability | Acceptance | FE | Offline evidence | BE/Data |')
    inCapTable = true
    continue
  }
  if (inCapTable && /^\|---\|---\|---\|---\|---\|$/.test(line)) {
    out.push('|---|---|---|---|---|---|')
    continue
  }
  const match = /^\| (F-(?:DAT|ADV|SAL|LST|SHP|COL|XC)-\d\d) \| (.*) \| (AC-[A-Z]+-\d\d) \| MISSING \| (.*) \|$/.exec(line)
  if (match) {
    const [, id, capability, acceptance, backend] = match
    const entry = rows[id]
    if (!entry) throw new Error(`No status mapping for ${id}`)
    const [status, evidence, note] = entry
    counts[status] += 1
    const fe = note ? `${status} (${note})` : status
    out.push(`| ${id} | ${capability} | ${acceptance} | ${fe} | ${evidence} | ${backend} |`)
    continue
  }
  if (line.trim() === '' || !line.startsWith('|')) inCapTable = line.startsWith('|') ? inCapTable : false
  out.push(line)
}
text = out.join('\n')

const mapped = Object.keys(rows).length
console.log(JSON.stringify({ mapped, counts }))
writeFileSync(file, text, 'utf8')
