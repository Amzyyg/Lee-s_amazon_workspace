// One native value contract for the SDK and the file writer. No semantic classification,
// source scheduling, quote normalization, business acceptance, or caller-controlled disk paths.
const object = (properties, required = Object.keys(properties)) => ({ type: 'object', properties, required, additionalProperties: false });
const text = { type: 'string' }, nonempty = { type: 'string', minLength: 1 };
const list = items => ({ type: 'array', items });
const choice = (...values) => ({ type: 'string', enum: values });
const evidence = list(object({ source_id: nonempty, field: choice('question','answer'), quote: nonempty }));
const finding = object({ issue_id: nonempty, subject: choice('page','alternative','unclear'), stance: choice('positive','negative','conditional','unknown','conflict','neutral'), evidence, note: text }, ['issue_id','subject','stance','evidence']);
const row = object({ cells: list(text), evidence, keyword: object({ term: nonempty, origin: choice('source','derived'), use: choice('candidate','conditional','exclude') }) }, ['cells','evidence']);
const report = {
  title: nonempty, data_state: choice('ready','insufficient'), insufficient_reason: text,
  conclusions: list(object({ text: nonempty, evidence })),
  sections: list(object({ id: choice('profile','positioning','market','audiences','scenarios','comparison','gaps','business','decisions','actions','keywords','opportunities','contradictions'), columns: list(nonempty), rows: list(row), absence_note: text }, ['id','columns','rows'])),
  record_reviews: list(object({ source_id: nonempty, status: choice('used','context','unreliable','empty','duplicate'), note_zh: nonempty })),
  qa_catalog: list(object({ id: nonempty, question_zh: nonempty, representative_source_id: nonempty, answer_summary_zh: nonempty, content_takeaway_zh: nonempty, evidence })),
  qa_assignments: list(object({ source_id: nonempty, answer_quality: choice('usable','empty','error','truncated','unusable'), quality_note_zh: text, topic_reviews: list(object({ topic_id: nonempty, answer_state: choice('substantive','nonanswer','uncertain','empty','error'), note_zh: nonempty })) })),
  issue_catalog: list(object({ id: nonempty, name_zh: nonempty, definition_zh: nonempty })),
  issue_reviews: list(object({ source_id: nonempty, complete: { type: 'boolean' }, findings: list(finding) })),
};
const select = {
  clusters: list(object({ id: nonempty, title_zh: nonempty, question_zh: nonempty, rationale: nonempty, question_ids: list(nonempty), representative_question_id: nonempty })),
  exclusions: list(object({ question_id: nonempty, reason: nonempty })), scope_note: text,
  collection_questions: list(object({ origin: choice('top5','core','additional'), source_cluster_id: text, collection_question: nonempty, conditions: text, rewrite_note: text }, ['origin','collection_question','conditions','rewrite_note'])),
  core_review: list(object({ direction: choice('strengths','limits','fit','clarity','alternatives'), decision: choice('added','reused','notApplicable'), reason: nonempty })),
};
export const workflowDataSchema = step => ({ ...object(step === 'select' ? select : report, []), minProperties: 1 });
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value) && [Object.prototype,null].includes(Object.getPrototypeOf(value));
// Strict type checking also at the mutation boundary; SDK coercion is not business truth.
function shape(value, spec, at = 'data') {
  if (spec.type === 'object') {
    if (!plain(value)) return at;
    if (Object.keys(value).some(key => !Object.hasOwn(spec.properties,key))) return at;
    const missing = spec.required.find(key => !Object.hasOwn(value,key)); if (missing) return at + '.' + missing;
    if (spec.minProperties && Object.keys(value).length < spec.minProperties) return at;
    for (const key of Object.keys(value)) { const issue = shape(value[key],spec.properties[key],at + '.' + key); if (issue) return issue; }
  } else if (spec.type === 'array') {
    if (!Array.isArray(value)) return at;
    for (let i=0;i<value.length;i++) { const issue = shape(value[i],spec.items,`${at}[${i}]`); if (issue) return issue; }
  } else if (typeof value !== spec.type || (spec.minLength && !value.trim()) || (spec.enum && !spec.enum.includes(value))) return at;
  return null;
}
const reportIdentity = { record_reviews:'source_id', qa_assignments:'source_id', issue_reviews:'source_id', sections:'id', qa_catalog:'id', issue_catalog:'id' };
const preservedIdentity = new Set(['record_reviews','qa_assignments','issue_reviews','sections']);
export function serializeWorkflowChange(current, input, step, edit = false) {
  const fail = (code,message) => ({ ok: false, error: { code,message } });
  const allowed = edit ? ['path','data','index','deleteCount'] : ['path','data','mode'];
  if (!plain(input) || Object.keys(input).some(key => !allowed.includes(key))) return fail('workflowFileInvalid','只接受原生data对象及当前工具声明的字段；不接受content、JSON字符串或旧文本替换参数。');
  const spec = workflowDataSchema(step), issue = shape(input.data,spec);
  if (issue) return { ok:false, error:{ code:'workflowFileInvalid', path:issue, message:`${issue}：需要工具声明中的原生字段类型和完整条目；不接受空占位对象、字符串化JSON或未知字段。` } };
  const chunk = JSON.stringify(input.data);
  if (chunk.length > 64000) return fail('workflowFileLimit','本次data序列化后超过64000字符，请按完整数组条目分批；原文件未改变。');
  const before = current === null ? {} : JSON.parse(current), next = JSON.parse(JSON.stringify(before)), entries = Object.entries(input.data);
  if (edit) {
    if (entries.length !== 1 || !Array.isArray(entries[0][1])) return fail('workflowFileInvalid','局部修改的data只能包含一个数组字段；标量或完整字段修改用workflow_write的set。');
    const [field,items] = entries[0], target = next[field];
    if (!Array.isArray(target) || !Number.isSafeInteger(input.index) || input.index < 0 || input.index > target.length || !Number.isSafeInteger(input.deleteCount) || input.deleteCount < 0 || input.deleteCount > target.length-input.index) return fail('workflowFileConflict','数组或范围无效；index从0开始，deleteCount不得超过剩余条目，原文件未改变。');
    target.splice(input.index,input.deleteCount,...items);
  } else {
    const mode = input.mode ?? 'set';
    if (!['set','append','upsert'].includes(mode)) return fail('workflowFileInvalid','mode只允许set、append或upsert；局部身份条目修正用upsert，set替换整个明确提供的顶层字段。');
    for (const [field,value] of entries) {
      if (mode === 'upsert') {
        const key = step === 'report' ? reportIdentity[field] : null, existing = next[field] ?? [];
        if (!key || !Array.isArray(value) || !Array.isArray(existing)) return {ok:false,error:{code:'workflowFileInvalid',path:`data.${field}`,message:'upsert仅支持report的来源审核、QA/关注点目录和sections身份数组；每项须为完整条目，不支持标量或conclusions。'}};
        if (new Set(value.map(item=>item[key])).size !== value.length || new Set(existing.map(item=>item[key])).size !== existing.length) return {ok:false,error:{code:'workflowFileConflict',path:`data.${field}`,message:'upsert的当前数组或提交数组有重复身份，不能猜选哪一项；请用明确的set或edit修正重复项并保留其他身份。'}};
        const merged = [...existing], positions = new Map(existing.map((item,index)=>[item[key],index]));
        for (const item of value) { const index=positions.get(item[key]); if (index === undefined) { positions.set(item[key],merged.length); merged.push(item); } else merged[index]=item; }
        next[field] = merged;
      } else {
        if (mode === 'append' && (!Array.isArray(value) || (Object.hasOwn(next,field) && !Array.isArray(next[field])))) return fail('workflowFileInvalid','append仅允许数组字段；标量请用set，原文件未改变。');
        next[field] = mode === 'append' ? [...(next[field] ?? []),...value] : value;
      }
    }
  }
  if (step === 'report') for (const [field] of entries) {
    if (!preservedIdentity.has(field) || !Array.isArray(before[field])) continue;
    const key=reportIdentity[field], retained=new Set(next[field].map(item=>item[key])), lost=new Set(before[field].map(item=>item[key]).filter(id=>!retained.has(id)));
    if (lost.size) return {ok:false,error:{code:'workflowFileCoverageLoss',path:`data.${field}`,previousCount:before[field].length,receivedCount:next[field].length,lostIdentityCount:lost.size,message:`data.${field}：本次操作会丢失${lost.size}个已有来源/章节身份；原文件未改变。局部修正请用mode:"upsert"提交该身份的完整条目，或保留全部身份后再set/edit；不要清空数组再分批重建。`}};
  }
  const content = JSON.stringify(next,null,2);
  if (Buffer.byteLength(content) > 2*1024*1024) return fail('workflowFileLimit','分析文件超过2MiB，原文件未改变。');
  return { content, changed: content !== current, arrays: Object.fromEntries(Object.entries(next).filter(([,value])=>Array.isArray(value)).map(([key,value])=>[key,value.length])) };
}

// RFC6901 value lookup on JSON data only. No eval, inherited keys, coercion or source edits.
export function workflowJsonPointer(content, pointer) {
  const invalid = () => ({ ok:false,error:{code:'workflowFileInvalid',message:'JSON pointer无效或不存在；须以/开头、至多512字符/32层，数组下标从0开始；禁止原型路径。'} });
  if (typeof pointer !== 'string' || pointer.length > 512 || (pointer !== '' && !pointer.startsWith('/'))) return invalid();
  const parts = pointer === '' ? [] : pointer.slice(1).split('/');
  if (parts.length > 32 || parts.some(part=>/~(?:[^01]|$)/.test(part))) return invalid();
  let value; try { value=JSON.parse(content.replace(/^\uFEFF/,'')); } catch { return invalid(); }
  for (const part of parts) {
    const key=part.replace(/~1/g,'/').replace(/~0/g,'~');
    if (['__proto__','prototype','constructor'].includes(key) || value===null || typeof value!=='object' || !Object.hasOwn(value,key)) return invalid();
    if (Array.isArray(value) && (!/^(0|[1-9]\d*)$/.test(key) || !Number.isSafeInteger(Number(key)) || Number(key)>=value.length)) return invalid();
    value=value[key];
  }
  return {content:JSON.stringify(value,null,2)};
}
