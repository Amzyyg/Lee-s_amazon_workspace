const knowledgeTools = new Set(['library_skill_use', 'library_knowledge_read', 'knowledge_search', 'asset_read', 'skill_use', 'product_cards_search', 'library_catalog', 'skill_catalog']);
const markers = ['\n\n以下是用户本次明确选择的已保存竞品资料', '\n\n当前经营知识选择', '\n\n当前记忆与技能选择', '\n\n当前分析角色'];
// An auditable character/4 estimate of actual host context. It is NEVER a partition of SDK usage.
export function contextBreakdown({ systemPrompt, tools = [], messages = [] }) {
  const chars = { system: systemPrompt.length, conversation: 0, tools: 0, knowledge: 0 };
  let complete = true;
  chars.tools += JSON.stringify(tools.map(({ name, description, parameters }) => ({ name, description, parameters }))).length;
  const userText = text => {
    const positions = markers.map(marker => text.indexOf(marker)).filter(index => index >= 0), boundary = positions.length ? Math.min(...positions) : text.length;
    chars.conversation += boundary; chars.knowledge += text.length - boundary;
  };
  for (const message of messages) {
    const role = message.role;
    if (!['user', 'assistant', 'toolResult'].includes(role)) complete = false;
    const category = role === 'toolResult' ? (knowledgeTools.has(message.toolName) ? 'knowledge' : 'tools') : 'conversation';
    const blocks = typeof message.content === 'string' ? [{ type: 'text', text: message.content }] : message.content ?? [];
    for (const block of blocks) {
      if (block.type === 'image') { complete = false; continue; }
      if (block.type === 'toolCall') { chars.tools += JSON.stringify({ name: block.name, arguments: block.arguments }).length; continue; }
      const text = block.type === 'text' ? block.text : block.type === 'thinking' ? block.thinking : null;
      if (typeof text !== 'string') { complete = false; continue; }
      if (role === 'user') userText(text); else chars[category] += text.length;
    }
  }
  const parts = Object.fromEntries(Object.entries(chars).map(([key, value]) => [key, Math.ceil(value / 4)]));
  return { basis: 'host-estimate', ...parts, total: Object.values(parts).reduce((a, b) => a + b, 0), complete, note: '按实际系统提示、当前消息、工具定义/结果和宿主资料标记的字符数÷4估算；资料工具结果归知识。独立于SDK总量，不是计费Token；不含协议开销' + (complete ? '。' : '，图片、压缩摘要或未识别块不能完整归因。') };
}
