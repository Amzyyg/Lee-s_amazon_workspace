import { randomUUID } from 'node:crypto';
import { metadataBlock, cautionsFor, LEVELS, ID_FIELDS, LABEL_FIELDS } from './advice.mjs';
import { sameScope } from './business.mjs';
const own = (v, key) => v != null && Object.hasOwn(v, key);
const nonempty = v => typeof v === 'string' && v.length > 0;
const tableLevels = { budget: 'campaign', targets: 'target', 'search-terms': 'searchTerm' };
const operations = { diagnostic_advertising: '/api/business-diagnostics/advertising', review_advertising: '/api/daily-review/advertising', diagnostic_asin: '/api/business-diagnostics/asin', review_asin: '/api/daily-review/asin' };
const reject = () => { throw new Error('WORKBENCH_ADVICE_INVALID'); };
const text = (v, max) => { if (!nonempty(v) || !v.trim() || v.length > max) reject(); return v.trim(); };
const list = (v, max, size, minimum = 0) => { if (!Array.isArray(v) || v.length < minimum || v.length > max) reject(); return v.map(x => text(x, size)); };
export function workbenchAdviceSource(record, id, allowedEvidenceIds) {
  if (!allowedEvidenceIds.includes(id)) reject();
  const reference = record.evidence?.find(item => item.id === id), data = own(record.evidenceData, id) ? record.evidenceData[id] : null;
  if (reference?.kind !== 'workbench' || reference.toolName !== 'workbench_query' || !own(operations, reference.operation) || reference.endpoint !== operations[reference.operation] || !data?.queryEcho) reject();
  const q = reference.query, echo = data.queryEcho, scope = {};
  for (const key of ['sourceAccount', 'marketId', 'asin', 'endDate', 'displayCurrency']) {
    const value = key === 'displayCurrency' ? q?.[key] ?? 'original' : q?.[key];
    if (!nonempty(value) || value !== echo[key]) reject(); scope[key] = value;
  }
  if (!/^[A-Z0-9]{10}$/.test(scope.asin) || !/^\d{4}-\d{2}-\d{2}$/.test(scope.endDate) || !Number.isFinite(Date.parse(scope.endDate)) || new Date(scope.endDate).toISOString().slice(0, 10) !== scope.endDate || !['original', 'USD', 'EUR', 'GBP', 'CNY'].includes(scope.displayCurrency)) reject();
  if (echo.route !== (reference.operation.endsWith('_advertising') ? 'advertising' : 'asin')) reject();
  if (echo.route === 'advertising') for (const key of ['level', 'adType', 'campaignId', 'adGroupId', 'targetFamily', 'targetId']) {
    const expected = q[key] ?? (key === 'adType' || key === 'targetFamily' ? 'all' : null), actual = echo[key];
    if (expected !== null && expected !== 'all' && actual !== expected || key === 'level' && !expected) reject();
  }
  return { reference, data, scope };
}
function primarySource(record, input, allowed) {
  const saved = workbenchAdviceSource(record, input.evidenceId, allowed), { data, reference, scope } = saved;
  if (!reference.operation.endsWith('_advertising')) reject();
  text(input.objectKey, 8192); let row, tableId;
  if (reference.operation === 'diagnostic_advertising') {
    if (input.tableId !== undefined && input.tableId !== 'children') reject();
    const found = data.children?.filter(item => item.identity?.key === input.objectKey); if (found?.length !== 1) reject(); row = found[0]; tableId = 'children';
  } else {
    tableId = input.tableId;
    if (!own(tableLevels, tableId) || tableLevels[tableId] !== data.queryEcho.level) reject();
    const tables = data.tables?.filter(item => item.id === tableId); if (tables?.length !== 1) reject();
    const found = tables[0].rows?.filter(item => item.key === input.objectKey); if (found?.length !== 1 || !found[0].identity) reject();
    const raw = found[0], i = raw.identity, level = tableLevels[tableId];
    row = { identity: { level, key: raw.key, sourceAccount: scope.sourceAccount, marketId: scope.marketId, adType: i.adType, campaignId: i.campaignId, adGroupId: level === 'campaign' ? null : i.adGroupId, targetFamily: level === 'campaign' ? null : i.targetFamily, targetId: level !== 'campaign' && i.targetFamily === 'productTarget' ? i.targetId : null, keywordId: level !== 'campaign' && i.targetFamily === 'keyword' ? i.targetId : null, searchTerm: level === 'searchTerm' ? i.searchTerm : null, normalizedSearchTerm: null, reportKind: null, currency: i.currency }, labels: Object.fromEntries(LABEL_FIELDS.map(key => [key, key === 'campaignName' && level === 'campaign' || key === 'targetText' && level === 'target' ? raw.label : key === 'matchType' ? i.matchType : key === 'searchTerm' && level === 'searchTerm' ? i.searchTerm : null])), association: { status: i.association }, coverage: { state: raw.values?.coverage } };
  }
  const i = row.identity;
  if (!LEVELS[input.kind]?.includes(i.level) || i.level !== data.queryEcho.level || i.sourceAccount !== scope.sourceAccount || i.marketId !== scope.marketId || !['SP', 'SB', 'SD'].includes(i.adType) || !nonempty(i.campaignId)) reject();
  for (const key of ID_FIELDS) if (!own(i, key) || i[key] !== null && typeof i[key] !== 'string') reject();
  for (const key of LABEL_FIELDS) if (!own(row.labels, key) || row.labels[key] !== null && typeof row.labels[key] !== 'string') reject();
  if (i.level !== 'campaign' && !nonempty(i.adGroupId)) reject();
  if (['target', 'searchTerm'].includes(i.level) && (!['keyword', 'productTarget'].includes(i.targetFamily) || !nonempty(i.targetFamily === 'keyword' ? i.keywordId : i.targetId))) reject();
  if (i.level === 'searchTerm' && !nonempty(i.searchTerm)) reject();
  for (const key of ['adType', 'campaignId', 'adGroupId', 'targetFamily']) if (nonempty(reference.query[key]) && reference.query[key] !== 'all' && i[key] !== reference.query[key]) reject();
  if (nonempty(reference.query.targetId) && (i.targetFamily === 'keyword' ? i.keywordId : i.targetId) !== reference.query.targetId) reject();
  return { ...saved, row, tableId };
}
export function collectWorkbenchAdvice(source, record, allowedEvidenceIds) {
  try {
    const block = metadataBlock(source); if (!block) return { text: source, advice: [], adviceIssue: null };
    if (record.dataAccess !== 'workspace') reject();
    const payload = JSON.parse(block.json);
    if (payload.version !== 1 || Object.keys(payload).some(k => !['version', 'items'].includes(k)) || !Array.isArray(payload.items) || payload.items.length < 1 || payload.items.length > 8) reject();
    const seen = new Set();
    const advice = payload.items.map(input => {
      if (!input || Object.keys(input).some(k => !['kind', 'evidenceId', 'objectKey', 'tableId', 'contextEvidenceIds', 'title', 'reason', 'risks', 'recheck'].includes(k))) reject();
      const primary = primarySource(record, input, allowedEvidenceIds), key = JSON.stringify([input.evidenceId, primary.tableId, input.objectKey, input.kind]); if (seen.has(key)) reject(); seen.add(key);
      const ids = list(input.contextEvidenceIds ?? [], 3, 160), contexts = ids.map(id => { const context = workbenchAdviceSource(record, id, allowedEvidenceIds); if (!sameScope(context.scope, primary.scope)) reject(); return context; });
      return { id: randomUUID(), kind: input.kind, status: 'pendingReview', evidenceId: input.evidenceId, contextEvidenceIds: ids, objectKey: input.objectKey, identity: Object.fromEntries(ID_FIELDS.map(k => [k, primary.row.identity[k]])), labels: Object.fromEntries(LABEL_FIELDS.map(k => [k, primary.row.labels[k]])), title: text(input.title, 120), reason: text(input.reason, 1500), risks: list(input.risks, 5, 500, 1), recheck: list(input.recheck, 5, 500, 1), cautions: [...cautionsFor(input.kind, primary, contexts), '工作台精确来源适配仅确认对象；复盘规则与归属沿用原后端，不认证建议正确或已执行。'], sourceRef: { operation: primary.reference.operation, tableId: primary.tableId, objectKey: input.objectKey, scope: primary.scope } };
    });
    return { text: block.text, advice, adviceIssue: null };
  } catch { return { text: source, advice: [], adviceIssue: { code: 'adviceInvalid', message: '工作台建议来源、任务证据、范围或精确对象不匹配，整批未录卡；原文保留且未执行业务。' } }; }
}
export const WORKBENCH_ADVICE_METHOD = '\n工作台广告建议：仅在用户需要时，可使用agent-advice v1围栏格式（kind/evidenceId/objectKey/contextEvidenceIds/title/reason/risks/recheck）。主证据仅限本任务workbench_query的diagnostic_advertising（objectKey=children.identity.key）或review_advertising（必须tableId=budget|targets|search-terms，objectKey为该表精确row.key）。不要用ads_*列表、跨活动汇总表、名称或猜造ID生成卡；其他建议仍用普通文字。contextEvidenceIds最多3个同范围diagnostic/review ASIN或广告证据。保持共享归属、缺数、归因成熟与后端规则，不编造竞价/预算值、不执行。最多8条，每条title<=120、reason<=1500，risks/recheck各1..5条<=500。引用存在不是建议正确。';
