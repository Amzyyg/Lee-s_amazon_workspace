import { estimateTokens } from '@earendil-works/pi-coding-agent';

export function compactionPolicy(model) {
  const reserveTokens = Math.min(Math.floor(model.contextWindow * 0.5), Math.max(model.maxTokens + 1024, Math.floor(model.contextWindow * 0.2)));
  return { enabled: true, reserveTokens, keepRecentTokens: Math.max(128, Math.min(16000, Math.floor((model.contextWindow - reserveTokens) * 0.3))) };
}
export function compactionInfo(entries = []) {
  const items = entries.filter(entry => entry.type === 'compaction');
  const last = items.at(-1);
  return { count: items.length, lastAt: last?.timestamp ?? null, tokensBefore: last?.tokensBefore ?? null };
}
export function needsPreflightCompaction(manager, model, text, images, policy) {
  const messages = manager.buildSessionContext().messages;
  if (!messages.some(message => message.role === 'assistant')) return false;
  const historyTokens = messages.reduce((sum, message) => sum + estimateTokens(message), 0);
  const incoming = estimateTokens({ role: 'user', content: [{ type: 'text', text }, ...images.map(image => ({ type: 'image', data: image.data, mimeType: image.mimeType }))], timestamp: Date.now() });
  return historyTokens + incoming > model.contextWindow - policy.reserveTokens;
}
export const SUMMARY_INSTRUCTIONS = '请保留本会话的经营范围（账户、站点、ASIN、日期、币种）、用户目标和约束、证据ID/查询参数/来源/时间窗口/缺失情况、已确认事实、未证实假设及下一步。不能把缺失改成零、把相关性改成因果或引入其他会话内容。历史图片原件仍保存在用户对话中；摘要不能代替未观察过的图片细节。保持简洁。';
