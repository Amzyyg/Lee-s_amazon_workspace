import { randomUUID } from 'node:crypto';
import { sameScope } from './business.mjs';

const LEVELS = {
  negative: ['searchTerm'], bid: ['target'], budget: ['campaign'],
  observe: ['campaign', 'adGroup', 'target', 'searchTerm'],
  isolate: ['target', 'searchTerm'], scale: ['campaign', 'adGroup', 'target'],
};
const ID_FIELDS = ['level', 'key', 'sourceAccount', 'marketId', 'adType', 'campaignId', 'adGroupId', 'targetFamily', 'targetId', 'keywordId', 'searchTerm', 'normalizedSearchTerm', 'reportKind', 'currency'];
const LABEL_FIELDS = ['campaignName', 'adGroupName', 'targetText', 'matchType', 'targetingType', 'origin', 'searchTerm'];
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const nonempty = value => typeof value === 'string' && value.trim().length > 0;
function fail() { throw new Error('ADVICE_INVALID'); }
function text(value, max) { if (!nonempty(value) || value.length > max) fail(); return value.trim(); }
function strings(value, maxItems, maxLength, minItems = 1) {
  if (!Array.isArray(value) || value.length < minItems || value.length > maxItems) fail();
  return value.map(item => text(item, maxLength));
}

// Only a top-level reserved fence is metadata; an example inside another code fence is ordinary text.
function metadataBlock(source) {
  const lines = source.split(/\r?\n/);
  let fence = null; let start = -1; let content = []; let found = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (fence) {
      const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
      if (close && close[1][0] === fence.char && close[1].length >= fence.length) {
        if (start !== -1) {
          if (found) fail();
          found = { start, end: i, json: content.join('\n') };
        }
        fence = null; start = -1; content = [];
      } else if (start !== -1) content.push(line);
      continue;
    }
    const open = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (!open) continue;
    fence = { char: open[1][0], length: open[1].length };
    if (open[1] === '```' && open[2].trim() === 'agent-advice') start = i;
  }
  if (start !== -1) fail();
  if (!found) return null;
  if (found.json.length > 32768) fail();
  return { ...found, text: [...lines.slice(0, found.start), ...lines.slice(found.end + 1)].join('\n').trim() };
}

function savedEvidence(record, id) {
  if (!nonempty(id) || id.length > 160) fail();
  const reference = record.evidence?.find(item => item.id === id);
  const data = Object.hasOwn(record.evidenceData ?? {}, id) ? record.evidenceData[id] : null;
  if (!reference || !object(data) || !sameScope(reference.scope, record.businessScope) || !sameScope(data.queryEcho, record.businessScope)) fail();
  return { reference, data };
}
function objectFromEvidence(record, input) {
  const evidence = savedEvidence(record, input.evidenceId);
  if (evidence.reference.toolName !== 'business_advertising' || evidence.reference.endpoint !== '/api/business-diagnostics/advertising' || evidence.data.queryEcho.route !== 'advertising') fail();
  if (!nonempty(input.objectKey) || input.objectKey.length > 8192) fail();
  const rows = evidence.data.children?.filter(row => row.identity?.key === input.objectKey);
  if (!Array.isArray(rows) || rows.length !== 1) fail();
  const row = rows[0]; const identity = row.identity;
  if (!LEVELS[input.kind]?.includes(identity.level) || identity.level !== evidence.data.queryEcho.level) fail();
  if (identity.sourceAccount !== record.businessScope.sourceAccount || identity.marketId !== record.businessScope.marketId || !['SP', 'SB', 'SD'].includes(identity.adType) || !nonempty(identity.campaignId)) fail();
  if (identity.level !== 'campaign' && !nonempty(identity.adGroupId)) fail();
  if (['target', 'searchTerm'].includes(identity.level)) {
    if (!['keyword', 'productTarget'].includes(identity.targetFamily)) fail();
    if (!nonempty(identity.targetFamily === 'keyword' ? identity.keywordId : identity.targetId)) fail();
  }
  if (identity.level === 'searchTerm' && !nonempty(identity.searchTerm)) fail();
  for (const field of ID_FIELDS) if (identity[field] !== null && typeof identity[field] !== 'string') fail();
  if (!object(row.labels)) fail();
  for (const field of LABEL_FIELDS) if (row.labels[field] !== null && typeof row.labels[field] !== 'string') fail();
  return { ...evidence, row };
}
function cautionsFor(kind, primary, contexts) {
  const { row, reference } = primary;
  const cautions = ['模型生成的待人工复核建议，尚未执行；对象和证据绑定不等于建议正确。', '广告归因可能未成熟，样本与非重叠窗口须核对；相关变化不证明因果。'];
  if (row.association?.status !== 'exclusive') cautions.push('该对象的ASIN关联为共享或未确认；不能把整组花费/效果分配为单ASIN结果。');
  if (reference.completeness !== 'complete' || row.coverage?.state !== 'complete') cautions.push('证据或对象覆盖不完整；已知小计不能当作全窗口完整表现。');
  if (reference.truncated) cautions.push('此证据只包含分页中的部分对象，不能由本页推断全量排名或整体最优。');
  if (!row.identity.currency) cautions.push('来源币种未确认；显示换算币种以证据conversion为准，不合并原币。');
  if (['negative', 'isolate', 'scale'].includes(kind)) cautions.push('未接入保护词/品牌词经营约束；需人工核对相关性、匹配类型及误伤风险。');
  if (['bid', 'budget', 'scale'].includes(kind)) cautions.push('当前接口未提供实时竞价、预算/耗尽及目标盈亏口径；不能据此直接执行或确定调整金额。');
  if (['target', 'searchTerm'].includes(row.identity.level) && !row.labels.matchType) cautions.push('源证据缺少匹配类型，不推断为精准、词组或广泛。');
  const tools = new Set(contexts.map(item => item.reference.toolName));
  if (!tools.has('business_asin_overview') && !(tools.has('business_sales_windows') && tools.has('business_inventory'))) cautions.push('该条未同时关联销售/利润与库存证据；不能声称已完成经营约束复核。');
  return cautions;
}

/** Validate the whole recommendation batch against this session's saved evidence. Never performs a network or business write. */
export function collectAdvertisingAdvice(source, record) {
  try {
    const block = metadataBlock(source);
    if (!block) return { text: source, advice: [], adviceIssue: null };
    if (!record.businessScope) fail();
    const payload = JSON.parse(block.json);
    if (!object(payload) || payload.version !== 1 || Object.keys(payload).some(key => !['version', 'items'].includes(key)) || !Array.isArray(payload.items) || payload.items.length < 1 || payload.items.length > 8) fail();
    const seen = new Set();
    const advice = payload.items.map(input => {
      if (!object(input) || !Object.hasOwn(LEVELS, input.kind) || Object.keys(input).some(key => !['kind', 'evidenceId', 'objectKey', 'contextEvidenceIds', 'title', 'reason', 'risks', 'recheck'].includes(key))) fail();
      const primary = objectFromEvidence(record, input);
      const key = JSON.stringify([input.kind, input.evidenceId, input.objectKey]);
      if (seen.has(key)) fail();
      seen.add(key);
      const contextEvidenceIds = strings(input.contextEvidenceIds ?? [], 3, 160, 0);
      const contexts = contextEvidenceIds.map(id => savedEvidence(record, id));
      return {
        id: randomUUID(), kind: input.kind, status: 'pendingReview', evidenceId: input.evidenceId,
        contextEvidenceIds, objectKey: primary.row.identity.key,
        identity: Object.fromEntries(ID_FIELDS.map(field => [field, primary.row.identity[field]])),
        labels: Object.fromEntries(LABEL_FIELDS.map(field => [field, primary.row.labels[field]])),
        title: text(input.title, 120), reason: text(input.reason, 1500), risks: strings(input.risks, 5, 500), recheck: strings(input.recheck, 5, 500),
        cautions: cautionsFor(input.kind, primary, contexts),
      };
    });
    return { text: block.text, advice, adviceIssue: null };
  } catch {
    return { text: source, advice: [], adviceIssue: { code: 'adviceInvalid', message: '广告建议结构或本会话证据/对象引用不匹配；整批未录为建议卡，原回复保留且未执行任何操作。' } };
  }
}
export { metadataBlock, cautionsFor, LEVELS, ID_FIELDS, LABEL_FIELDS };

export const ADVERTISING_METHOD = `\n广告专项建议（仅在用户要求分析广告时）：
- 按需读取business_advertising中精确活动→广告组→投放→搜索词证据，使用原identity.key引用对象，不能用同名关键词合并跨活动/组/adType/keyword与productTarget身份。
- 对否词候选，先确认搜索词相关性、匹配类型与保护词/品牌词目标；对竞价/预算/放量，核对利润和库存约束。现有工具不提供实时竞价、预算耗尽、保护词政策、目标利润或盈亏平衡ACoS，不编造金额、统一阈值或已确认经营目标。缺数、归因未成熟、共享ASIN时应优先观察/人工核查，说明误伤风险，不能声称已操作广告。
- 可给negative（搜索词否词候选）、bid（投放竞价方向）、budget（活动预算方向）、observe（继续观察）、isolate（投放/搜索词独立验证）、scale（活动/组/投放放量候选）。只有证据充分才给具体候选，否则说明缺口而不造卡。每条写明证据、理由、风险、复查指标/窗口；无具体金额输入字段。
- 需要记录具体候选时，在中文说明末尾输出恰好一个agent-advice围栏JSON块，1至8条：{\"version\":1,\"items\":[{\"kind\":\"observe\",\"evidenceId\":\"实际保存的广告证据reference.id\",\"objectKey\":\"该证据children中完整identity.key\",\"contextEvidenceIds\":[],\"title\":\"简短建议标题\",\"reason\":\"基于已读事实的理由与限定\",\"risks\":[\"误伤/不确定性\"],\"recheck\":[\"明确复查指标和时间窗口\"]}]}。围栏必须以三个反引号加agent-advice单独开行、三个反引号单独闭行。contextEvidenceIds最多3个本会话已读销售/利润/库存等证据ID；有经营约束依据时必须关联，不能以空列表冒称已复核。title最多120字、reason1500字、risks/recheck各1至5条每条500字。元数据只保存待人工复核建议，不产生业务写入；无需建议的普通回答不要输出该块。`;
