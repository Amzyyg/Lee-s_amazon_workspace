import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { readJson, writeJson } from './storage.mjs';
import { shape, fail, now } from './asset-common.mjs';
const escape = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export class ArtifactStore {
  constructor(directory, tasks) { this.root = join(directory, 'artifacts'); this.tasks = tasks; }
  file(tid, aid) { if (!/^[a-f0-9]{64}$/.test(aid)) fail('artifactNotFound', '成果不存在。', 404); return join(this.root, tid, aid + '.json'); }
  get(sid, tid, aid) { this.tasks.get(tid, sid); const item = readJson(this.file(tid, aid), null); if (!item || item.sessionId !== sid || item.taskId !== tid) fail('artifactNotFound', '成果不存在。', 404); return item; }
  publish(sid, tid, input) {
    shape(input, ['confirmed', 'resultRevision', 'templateVersion', 'format']);
    if (input.confirmed !== true || input.templateVersion !== 1 || !['markdown', 'html'].includes(input.format)) fail('invalidInput', '请明确保存固定结果；模板1支持Markdown/HTML。', 400);
    const task = this.tasks.get(tid, sid), result = this.tasks.result(tid, sid, input.resultRevision);
    const id = createHash('sha256').update(JSON.stringify([tid, result.revision, 1, input.format])).digest('hex'), file = this.file(tid, id), old = readJson(file, null);
    if (old) return old;
    const sections = [['事实', result.facts], ['假设', result.hypotheses], ['反证', result.counterevidence], ['缺口与未解决问题', result.gaps]];
    const evidence = result.evidence?.length ? result.evidence.map(row => `- ${row.id}\n  查询窗口：${JSON.stringify(row.businessPeriod)}\n  源发布时间：${row.sourcePublishedAt ?? '未记录'}\n  读取时间：${row.retrievedAt ?? '未记录'}\n  覆盖：${row.completeness ?? '未记录'}\n  投影：${JSON.stringify(row.projection)}`).join('\n') : result.evidenceIds.map(eid => `- ${eid}`).join('\n') || '未记录';
    const advice = (task.adviceRecords ?? []).filter(row => row.resultRevision === result.revision).map(row => `- ${row.title}：${row.reason}\n  风险：${row.risks.join('；')}\n  限制：${row.cautions.join('；')}\n  复查：${row.recheck.join('；')}\n  证据：${row.evidenceId}${row.sourceRef ? '\n  原工作台来源/范围：'+JSON.stringify(row.sourceRef) : ''}`).join('\n') || '未记录';
    const body = `# 固定经营调查报告\n\n任务：${task.objective}\n任务ID：${tid}\n结果版本：${result.revision}\n运行：${result.runId} · ${result.runStatus}\n形成时间：${result.createdAt}\n范围：${JSON.stringify(task.scope)}\n\n仅建议，不执行。运行完成不等于数据完整、结论正确或问题解决。${result.status === 'incomplete' ? '本报告为部分结果。' : ''}\n\n## 结果原文\n\n${result.text}\n\n${sections.map(([title, rows]) => `## ${title}\n\n${rows.join('\n\n') || '未记录'}`).join('\n\n')}\n\n## 引用定位（非语义认证）\n\n${JSON.stringify(result.findings, null, 2)}\n\n## 证据\n\n${evidence}\n\n## 建议候选（未执行）\n\n${advice}\n\n## Skill与知识来源\n\n${JSON.stringify({ skills: result.assetRefs, knowledge: result.knowledgeSources, resources: result.resources }, null, 2)}\n`;
    const content = input.format === 'markdown' ? body : `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; sandbox"><title>固定经营调查报告</title><style>body{max-width:1000px;margin:32px auto;font:16px/1.7 sans-serif;padding:16px}pre{white-space:pre-wrap;overflow-wrap:anywhere}</style><body><pre>${escape(body)}</pre></body></html>`;
    const item = { id, sessionId: sid, taskId: tid, resultRevision: result.revision, runId: result.runId, templateVersion: 1, format: input.format, mediaType: input.format === 'html' ? 'text/html; charset=utf-8' : 'text/markdown; charset=utf-8', contentHash: createHash('sha256').update(content).digest('hex'), createdAt: now(), scope: task.scope, evidenceIds: result.evidenceIds, partial: result.status === 'incomplete', content };
    writeJson(file, item); return item;
  }
}
