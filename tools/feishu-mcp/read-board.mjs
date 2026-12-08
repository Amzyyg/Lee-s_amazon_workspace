import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { allowedTools, loadConfig, parseTestUrl, SafeError } from './config.mjs';

let client;
let transport;
let snapshot;
let output;
const deadline = setTimeout(() => {
  process.stderr.write('画板读取超过 120 秒，停止；不自动重试。\n');
  void transport?.close().finally(() => process.exit(1));
  setTimeout(() => process.exit(1), 3000).unref();
}, 120000);

async function call(name, args) {
  const result = await client.callTool({ name, arguments: args }, undefined, { timeout: 25000 });
  let data;
  try { data = JSON.parse(result.content?.find(item => item.type === 'text')?.text); } catch {}
  if (result.isError || (data && Object.hasOwn(data, 'code') && data.code !== 0)) {
    const code = Number.isSafeInteger(data?.code) ? data.code : 'unknown';
    const scopes = [...new Set(JSON.stringify(data ?? {}).match(/(?:board|docx|wiki):[a-z0-9_:]+/g) || [])];
    throw new SafeError(`${name} 失败：错误码=${code}${scopes.length ? `，响应提及权限=${scopes.join(',')}` : ''}。未输出凭据或原始错误。`);
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new SafeError(`${name} 返回格式无效。`);
  return data;
}

try {
  if (process.argv.length !== 3 || process.argv[2] !== '--read') throw new SafeError('用法：node read-board.mjs --read（只读当前私有配置中的文档画板）');
  const config = await loadConfig();
  let target = parseTestUrl(config.testUrl);
  if (!['docx', 'wiki'].includes(target.type)) throw new SafeError('画板定位需要 docx 文档或 wiki 页面链接。');
  transport = new StdioClientTransport({
    command: process.execPath,
    args: [fileURLToPath(new URL('./start.mjs', import.meta.url))],
    stderr: 'pipe',
  });
  transport.stderr?.resume();
  client = new Client({ name: 'local-feishu-board-reader', version: '1.0.0' });
  await client.connect(transport, { timeout: 20000 });
  const tools = await client.listTools(undefined, { timeout: 20000 });
  assert.deepEqual(tools.tools.map(tool => tool.name).sort(), [...allowedTools].sort());
  if (target.type === 'wiki') {
    const data = await call('wiki.v2.space.getNode', { params: { token: target.token } });
    if (data.node?.obj_type !== 'docx' || typeof data.node.obj_token !== 'string') throw new SafeError('该 wiki 节点不是可扫描画板的 docx 文档。');
    target = { type: 'docx', token: data.node.obj_token };
  }
  snapshot = { capturedAt: new Date().toISOString(), sourceUrl: config.testUrl, documentId: target.token, documentBlocksComplete: false, blocks: [], boards: [], remainingBoards: null };
  const stamp = snapshot.capturedAt.replace(/[:.]/g, '-');
  output = new URL(`../../private/feishu-mcp/board-reads/${stamp}/`, import.meta.url);
  await mkdir(output, { recursive: true });
  let pageToken;
  const seenPages = new Set();
  for (let page = 0; page < 5; page++) {
    const data = await call('docx.v1.documentBlock.list', {
      path: { document_id: target.token },
      params: { page_size: 500, document_revision_id: -1, ...(pageToken ? { page_token: pageToken } : {}) },
    });
    if (!Array.isArray(data.items) || typeof data.has_more !== 'boolean') throw new SafeError('文档块响应缺少列表或分页完整性标识。');
    snapshot.blocks.push(...data.items);
    if (!data.has_more) { snapshot.documentBlocksComplete = true; break; }
    if (typeof data.page_token !== 'string' || !data.page_token || seenPages.has(data.page_token)) throw new SafeError('文档块分页游标缺失或重复，停止以免重复请求。');
    seenPages.add(data.page_token);
    pageToken = data.page_token;
  }
  const boardIds = [...new Set(snapshot.blocks.map(block => block.board?.token).filter(value => typeof value === 'string' && value))];
  console.log(`文档块 ${snapshot.blocks.length} 个，分页已读完=${snapshot.documentBlocksComplete}，发现画板 ${boardIds.length} 个。`);
  snapshot.remainingBoards = Math.max(0, boardIds.length - 3);
  for (const [index, id] of boardIds.slice(0, 3).entries()) {
    const board = { index: index + 1, whiteboardId: id, status: 'pending' };
    snapshot.boards.push(board);
    try {
      const data = await call('board.v1.whiteboardNode.list', { path: { whiteboard_id: id } });
      if (!Array.isArray(data.nodes)) throw new SafeError('画板返回缺少 nodes 数组，不能判定为空画板。');
      board.data = data;
      board.status = 'read';
      const types = {};
      for (const node of data.nodes) types[node.type || 'unknown'] = (types[node.type || 'unknown'] || 0) + 1;
      console.log(`画板 ${board.index}：返回 ${data.nodes.length} 个节点；类型分布 ${JSON.stringify(types)}。`);
    } catch (error) {
      board.status = 'failed';
      board.error = error instanceof SafeError ? error.message : '画板请求未通过，未输出内部异常。';
      throw error;
    }
  }
  if (!boardIds.length) console.log('本次返回的文档块中未找到画板；不能据此推断其他嵌入内容可读。');
  if (!snapshot.documentBlocksComplete || snapshot.remainingBoards) console.log('PARTIAL 达到读取上限，未声称全部读取。');
} catch (error) {
  process.stderr.write(`${error instanceof SafeError ? error.message : '画板读取失败：MCP/网络/响应契约未通过，未输出内部异常。'}\n`);
  process.exitCode = 1;
} finally {
  try {
    if (snapshot && output) {
      await writeFile(new URL('snapshot.json', output), JSON.stringify(snapshot, null, 2) + '\n', { flag: 'wx', encoding: 'utf8' });
      console.log(`私有结果：${fileURLToPath(new URL('snapshot.json', output))}`);
    }
  } catch { process.stderr.write('私有结果保存失败；不代表读取内容已留存。\n'); process.exitCode = 1; }
  await client?.close().catch(() => {});
  await transport?.close().catch(() => {});
  clearTimeout(deadline);
}
