import { shape, text, strings, fail } from './asset-common.mjs';
import { locateEvidence, validateClaim, checkClaim, checkDerivation } from './evidence-checks.mjs';
const kinds = ['business', 'document', 'card', 'memory', 'knowledge'];
const own = (value, key) => value !== null && typeof value === 'object' && Object.hasOwn(value, key);
export function validateFindings(input, { record, task, execution }) {
  if (!Array.isArray(input) || input.length > 30) fail('invalidInput', '结论候选最多30项。', 400);
  const seen = new Set();
  return input.map(raw => {
    shape(raw, ['id', 'kind', 'text', 'citations', 'limitations', 'claim', 'derivation']);
    const id = text(raw.id, 160); if (seen.has(id)) fail('invalidInput', '结论ID不能重复。', 400); seen.add(id);
    if (!['fact', 'interpretation', 'hypothesis', 'recommendation'].includes(raw.kind) || !Array.isArray(raw.citations) || raw.citations.length > 20) fail('invalidInput', '结论类型或引用无效。', 400);
    const claim = validateClaim(raw.claim), metas = [];
    const citations = raw.citations.map((citation, index) => {
      shape(citation, ['sourceKind', 'sourceId', 'version', 'locator']);
      if (!kinds.includes(citation.sourceKind)) fail('invalidInput', '引用命名空间无效。', 400);
      const sourceId = text(citation.sourceId, 160), sourceKind = citation.sourceKind;
      if (sourceKind !== 'business' && (!Number.isSafeInteger(citation.version) || citation.version < 1)) fail('invalidInput', '知识引用必须有精确版本。', 400);
      const locator = citation.locator;
      if (locator !== undefined) {
        shape(locator, ['tableId', 'rowKey', 'field', 'section', 'window', 'currency', 'chunkIndex', 'offset', 'count']);
        for (const key of ['tableId', 'rowKey', 'field', 'section', 'window', 'currency']) if (locator[key] !== undefined) text(locator[key], 8192);
        for (const key of ['chunkIndex', 'offset', 'count']) if (locator[key] !== undefined && (!Number.isSafeInteger(locator[key]) || locator[key] < 0)) fail('invalidInput', '引用段范围无效。', 400);
      }
      let validation = { status: 'invalid', reason: '来源未在此任务或本轮实际读取，不能用其他命名空间充数。' };
      if (sourceKind === 'business') {
        const reference = record.evidence?.find(row => row.id === sourceId);
        if ((task.evidenceIds ?? []).includes(sourceId) && reference && own(record.evidenceData, sourceId)) { const located = locateEvidence(record.evidenceData[sourceId], locator, reference); validation = located.validation; metas[index] = located.meta; }
      } else if (sourceKind === 'document') {
        const chunks = (execution.knowledgeSources ?? []).filter(row => row.documentId === sourceId && row.documentVersion === citation.version);
        const reads = (execution.resources ?? []).filter(row => row.kind === 'document' && row.id === sourceId && row.version === citation.version && row.phase === 'read' && row.source?.startsWith('document-body:'));
        if (locator?.chunkIndex !== undefined && chunks.some(row => row.chunkIndex === locator.chunkIndex)) validation = { status: 'valid', reason: '仅确认本轮检索片段身份，不证明模型解释正确。' };
        else if (locator?.offset !== undefined && locator.count > 0 && reads.some(row => locator.offset >= row.offset && locator.offset + locator.count <= row.offset + row.count)) validation = { status: 'valid', reason: '仅确认本轮已读取段位置。' };
        else if (chunks.length || reads.length) validation = { status: 'notRecorded', reason: '版本已读，但未提供有效片段/段位置。' };
      } else {
        const reads = (execution.resources ?? []).filter(row => row.kind === sourceKind && row.id === sourceId && row.version === citation.version && row.phase === 'read');
        if (reads.length) validation = { status: 'notRecorded', reason: '已读取此人工资料版本；不是本次业务证据。' };
        if (locator?.offset !== undefined && locator.count > 0 && reads.some(row => locator.offset >= (row.offset ?? 0) && locator.offset + locator.count <= (row.offset ?? 0) + row.count)) validation = { status: 'valid', reason: '仅确认人工资料实际读取段，非实时业务事实核验。' };
      }
      return { ...structuredClone(citation), sourceId, validation, ...(sourceKind === 'business' ? { checks: checkClaim(claim, metas[index]) } : {}) };
    });
    const derivation = checkDerivation(raw.derivation, citations, metas);
    return { id, kind: raw.kind, text: text(raw.text, 4000), citations, limitations: strings(raw.limitations, 20), ...(claim === undefined ? {} : { claim }), ...(derivation === undefined ? {} : { derivation }), verified: false };
  });
}
const str = { type: 'string' }, positive = { type: 'integer', minimum: 1 }, offset = { type: 'integer', minimum: 0 };
const schema = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
export const FINDINGS_SCHEMA = { type: 'array', maxItems: 30, items: schema({ id: str, kind: { type: 'string', enum: ['fact', 'interpretation', 'hypothesis', 'recommendation'] }, text: str, limitations: { type: 'array', items: str }, citations: { type: 'array', maxItems: 20, items: schema({ sourceKind: { type: 'string', enum: kinds }, sourceId: str, version: positive, locator: schema({ tableId: str, rowKey: str, field: str, section: { type: 'string', enum: ['metrics', 'values', 'identity'] }, window: str, currency: str, chunkIndex: offset, offset, count: positive }) }, ['sourceKind', 'sourceId']) }, claim: schema({ identity: schema(Object.fromEntries(['sourceAccount', 'marketId', 'asin', 'adType', 'campaignId', 'adGroupId', 'targetFamily', 'targetId', 'keywordId'].map(k => [k, str]))), period: schema({ start: str, end: str }, ['start', 'end']), currency: str, extent: { type: 'string', enum: ['row', 'all'] }, attribution: { type: 'string', enum: ['exclusiveAsin', 'shared'] }, measure: { type: 'string', enum: ['period', 'currentSnapshot'] } }), derivation: schema({ ruleId: { type: 'string', enum: ['decimalDifference'] }, inputs: { type: 'array', items: offset, minItems: 2, maxItems: 2 }, output: { type: ['string', 'null'] } }, ['ruleId', 'inputs', 'output']) }, ['id', 'kind', 'text', 'citations', 'limitations']) };
