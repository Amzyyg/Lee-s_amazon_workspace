import { shape, text, strings, fail, now } from './asset-common.mjs';
const nullableText = (value, max) => value === null || value === undefined ? null : text(value, max, true);
function day(value) { if (value == null) return null; if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) fail('invalidInput', '日期需为真实YYYY-MM-DD。', 400); return value; }
export function adviceReview(host, sid, tid, aid, input = undefined) {
  host.read(sid); const task = host.tasks.get(tid, sid), advice = task.adviceRecords?.find(row => row.id === aid);
  if (!advice) fail('adviceNotFound', '此任务没有该建议；旧消息不会伪造结果关联。', 404);
  const previous = task.adviceReviews?.filter(row => row.adviceId === aid).at(-1) ?? null;
  if (input === undefined) return { advice, review: previous };
  shape(input, ['expectedRevision', 'disposition', 'note', 'reportedHandling', 'followUp']);
  if (input.expectedRevision !== (previous?.revision ?? 0)) fail('adviceReviewConflict', '建议审阅已变化，未覆盖本地草稿。');
  if (!['pending', 'accepted', 'rejected', 'observing', 'closed'].includes(input.disposition)) fail('invalidInput', '人工审阅状态无效。', 400);
  let reportedHandling = null, followUp = null;
  if (input.reportedHandling != null) {
    shape(input.reportedHandling, ['kind', 'handledAt', 'description', 'beforeValue', 'afterValue']);
    if (input.reportedHandling.kind !== 'userReported') fail('invalidInput', '仅允许用户自报处理，不是业务回执。', 400);
    reportedHandling = { kind: 'userReported', handledAt: day(input.reportedHandling.handledAt), description: text(input.reportedHandling.description, 2000), beforeValue: nullableText(input.reportedHandling.beforeValue, 500), afterValue: nullableText(input.reportedHandling.afterValue, 500) };
  }
  if (input.followUp != null) {
    const value = input.followUp; shape(value, ['reviewOn', 'windowStart', 'windowEnd', 'metricKeys', 'baselineEvidenceIds']);
    const windowStart = day(value.windowStart), windowEnd = day(value.windowEnd);
    if ((windowStart === null) !== (windowEnd === null) || windowStart && windowStart > windowEnd) fail('invalidInput', '观察窗需同时提供起止，且起始不晚于结束。', 400);
    const baselineEvidenceIds = strings(value.baselineEvidenceIds, 20), allowed = [advice.evidenceId, ...advice.contextEvidenceIds];
    if (baselineEvidenceIds.some(id => !allowed.includes(id))) fail('invalidEvidence', '复查基线须来自原建议实际证据。');
    if (windowStart) for (const id of baselineEvidenceIds) {
      const data = host.read(sid).evidenceData?.[id];
      const periods = [data?.queryEcho?.startDate && data?.queryEcho?.endDate ? { start: data.queryEcho.startDate, end: data.queryEcho.endDate } : null, ...['yesterday', 'd7', 'd14', 'd30'].map(key => data?.windows?.[key])].filter(period => period?.start && period?.end);
      if (periods.some(period => windowStart <= period.end && windowEnd >= period.start)) fail('followUpWindowOverlap', '观察窗与选定基线业务窗口重叠；请明确选择后续不重叠窗口，未自动查询。', 400);
    }
    followUp = { reviewOn: day(value.reviewOn), windowStart, windowEnd, metricKeys: strings(value.metricKeys, 20), baselineEvidenceIds };
  }
  const review = { adviceId: aid, revision: (previous?.revision ?? 0) + 1, disposition: input.disposition, note: text(input.note ?? '', 4000, true), reportedHandling, followUp, actor: 'singleAdministrator', updatedAt: now() };
  host.tasks.update(tid, item => { item.adviceReviews ??= []; item.adviceReviews.push(review); });
  return { advice, review };
}
