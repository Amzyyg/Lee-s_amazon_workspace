import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

export const configPath = fileURLToPath(new URL('../../private/feishu-mcp/config.json', import.meta.url));
export const domain = 'https://open.feishu.cn';
export const allowedTools = Object.freeze([
  'docx.v1.document.get',
  'docx.v1.document.rawContent',
  'docx.v1.documentBlock.list',
  'drive.v1.file.list',
  'wiki.v2.space.list',
  'wiki.v2.space.getNode',
  'wiki.v2.spaceNode.list',
  'bitable.v1.app.get',
  'bitable.v1.appTable.list',
  'bitable.v1.appTableField.list',
  'bitable.v1.appTableRecord.search',
  'board.v1.whiteboardNode.list',
]);

export class SafeError extends Error {}

export async function loadConfig() {
  let data;
  try {
    data = JSON.parse((await readFile(configPath, 'utf8')).replace(/^\uFEFF/, ''));
  } catch {
    throw new SafeError('无法读取私有配置，或 JSON 格式不正确。不会输出文件内容。');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)
    || typeof data.appId !== 'string' || !/^cli_[a-zA-Z0-9]+$/.test(data.appId.trim())
    || typeof data.appSecret !== 'string' || !data.appSecret.trim()) {
    throw new SafeError('请先在 private/feishu-mcp/config.json 填写有效的 appId 和 appSecret。');
  }
  if (data.testUrl != null && typeof data.testUrl !== 'string') {
    throw new SafeError('testUrl 必须是字符串；没有测试链接时请保留空字符串。');
  }
  return { appId: data.appId.trim(), appSecret: data.appSecret.trim(), testUrl: (data.testUrl || '').trim() };
}

export function parseTestUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw new SafeError('测试链接格式不正确。'); }
  if (url.protocol !== 'https:' || !url.hostname.endsWith('.feishu.cn') || url.username || url.password || url.port) {
    throw new SafeError('测试仅接受 https://*.feishu.cn/ 的飞书链接。');
  }
  const match = /^\/(docx|wiki|base)\/([a-zA-Z0-9]+)\/?$/.exec(url.pathname);
  if (!match) throw new SafeError('首版测试支持新版文档 /docx/、知识库 /wiki/、多维表格 /base/ 链接。');
  return { type: match[1], token: match[2] };
}
