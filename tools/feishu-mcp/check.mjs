import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { allowedTools, domain, loadConfig, parseTestUrl, SafeError } from './config.mjs';

const mode = process.argv[2];
const offline = mode === '--offline';
let client;
let transport;
const deadline = setTimeout(() => {
  process.stderr.write('检测超过 120 秒，已终止；不自动重试。\n');
  void transport?.close().finally(() => process.exit(1));
  setTimeout(() => process.exit(1), 3000).unref();
}, 120000);

function codeOnly(value) {
  return Number.isSafeInteger(value) ? String(value) : 'unknown';
}

function parseToolData(result, name) {
  let body;
  try { body = JSON.parse(result.content?.find(item => item.type === 'text')?.text); } catch {}
  if (result.isError || (body && Object.hasOwn(body, 'code') && body.code !== 0)) {
    throw new SafeError(`${name} 调用失败，飞书错误码=${codeOnly(body?.code)}。需按实际错误码区分网络、权限及资源问题。`);
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new SafeError(`${name} 返回格式不符合官方 MCP 契约；未输出原始响应。`);
  }
  // lark-mcp@0.5.1 handler serializes response.data ?? response, not the HTTP envelope.
  // Each readTarget branch below still validates the required business fields.
  return body;
}

async function call(name, args) {
  const result = await client.callTool({ name, arguments: args }, undefined, { timeout: 25000 });
  return parseToolData(result, name);
}
 
async function checkResponseContract() {
  const { larkOapiHandler } = await import('@larksuiteoapi/lark-mcp/dist/mcp-tool/utils/handler.js');
  const options = { tool: { sdkName: 'read' } };
  for (const data of [{ content: 'offline fixture' }, { content: '' }, { items: [] }, { node: { obj_type: 'docx', obj_token: 'offline' } }]) {
    const result = await larkOapiHandler({ read: async () => ({ code: 0, data }) }, {}, options);
    assert.deepEqual(parseToolData(result, 'fixture'), data);
  }
  const businessError = await larkOapiHandler({ read: async () => ({ code: 99991672, msg: 'fixture' }) }, {}, options);
  assert.throws(() => parseToolData(businessError, 'fixture'), SafeError);
  const thrownError = await larkOapiHandler({ read: async () => { throw { response: { data: { code: 99991672 } } }; } }, {}, options);
  assert.throws(() => parseToolData(thrownError, 'fixture'), SafeError);
  for (const text of ['null', '[]', '"text"', 'not-json']) {
    assert.throws(() => parseToolData({ content: [{ type: 'text', text }] }, 'fixture'), SafeError);
  }
  console.log('PASS 官方生产 handler 返回契约：解包数据、空内容、业务错误、异常及畸形响应');
}

async function readTarget(target) {
  if (target.type === 'wiki') {
    const data = await call('wiki.v2.space.getNode', { params: { token: target.token } });
    if (!data.node?.obj_token || !data.node?.obj_type) throw new SafeError('知识库节点响应缺少对象标识。');
    console.log('PASS 知识库节点读取');
    target = { type: data.node.obj_type === 'bitable' ? 'base' : data.node.obj_type, token: data.node.obj_token };
  }
  if (target.type === 'docx') {
    const data = await call('docx.v1.document.rawContent', { path: { document_id: target.token } });
    if (typeof data.content !== 'string') throw new SafeError('文档接口未返回正文，不能判为内容读取成功。');
    console.log(`PASS 文档正文读取：${data.content.length} 字符（正文未输出，空文档可能为 0）`);
  } else if (target.type === 'base') {
    const data = await call('bitable.v1.appTable.list', { path: { app_token: target.token }, params: { page_size: 1 } });
    if (!Array.isArray(data.items)) throw new SafeError('多维表格接口缺少数据表列表。');
    if (!data.items.length) {
      console.log('PASS 多维表格目录读取；没有可用数据表，记录内容未验证');
      return;
    }
    const tableId = data.items[0].table_id;
    if (typeof tableId !== 'string') throw new SafeError('多维表格响应缺少 table_id。');
    const records = await call('bitable.v1.appTableRecord.search', {
      path: { app_token: target.token, table_id: tableId },
      params: { page_size: 1 },
      data: {},
    });
    if (!Array.isArray(records.items)) throw new SafeError('多维表格记录接口缺少记录列表。');
    console.log(`PASS 首张数据表记录查询：本页 ${records.items.length} 条（最多 1 条，不代表全部数据）`);
  } else {
    throw new SafeError('节点可读取，但其对象类型不在首版正文测试范围内，不能判为正文读取成功。');
  }
}

try {
  if (!['--offline', '--live', '--content-only'].includes(mode) || process.argv.length !== 3) {
    throw new SafeError('用法：node check.mjs --offline、--live 或 --content-only');
  }
  let target;
  if (!offline) {
    const config = await loadConfig();
    target = config.testUrl ? parseTestUrl(config.testUrl) : null;
    if (mode === '--live') {
    const response = await fetch(`${domain}/open-apis/auth/v3/tenant_access_token/internal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ app_id: config.appId, app_secret: config.appSecret }),
      redirect: 'error',
      signal: AbortSignal.timeout(20000),
    });
    const body = await response.json();
    if (!response.ok || body.code !== 0 || typeof body.tenant_access_token !== 'string' || !body.tenant_access_token) {
      throw new SafeError(`飞书应用认证失败：HTTP ${response.status}，错误码=${codeOnly(body.code)}。未输出凭据或响应全文。`);
    }
    console.log('PASS 飞书应用认证（访问令牌不输出、不落盘）');
    }
  }
  transport = new StdioClientTransport({
    command: process.execPath,
    args: [fileURLToPath(new URL('./start.mjs', import.meta.url)), ...(offline ? ['--offline'] : [])],
    stderr: 'pipe',
  });
  // Drain upstream diagnostics, which can include local paths. Never print raw SDK errors.
  transport.stderr?.resume();
  client = new Client({ name: 'local-feishu-check', version: '1.0.0' });
  await client.connect(transport, { timeout: 20000 });
  const listed = await client.listTools(undefined, { timeout: 20000 });
  assert.deepEqual(listed.tools.map(tool => tool.name).sort(), [...allowedTools].sort());
  console.log(`PASS MCP 初始化和工具目录：${listed.tools.length} 个精确白名单只读工具`);
  if (offline) {
    await checkResponseContract();
    let denied = false;
    try {
      const result = await client.callTool({ name: 'im.v1.message.create', arguments: {} });
      denied = result.isError === true;
    } catch { denied = true; }
    assert.equal(denied, true);
    console.log('PASS 未开放的发消息工具被拒绝');
    const disabled = await client.callTool({ name: 'docx.v1.document.rawContent', arguments: { path: { document_id: 'offline' } } });
    assert.equal(disabled.isError, true);
    console.log('PASS 离线模式禁用飞书 API 执行');
    assert.equal(parseTestUrl('https://example.feishu.cn/wiki/Abc123?from=from_copylink').type, 'wiki');
    for (const invalid of ['http://example.feishu.cn/docx/A', 'https://feishu.cn.evil.test/docx/A', 'https://evil.test/docx/A', 'https://example.feishu.cn/sheets/A']) {
      assert.throws(() => parseTestUrl(invalid), SafeError);
    }
    console.log('PASS 测试链接范围校验');
    console.log('仅完成离线检查；没有真实认证、内容读取或 PI-Desktop 宿主启用验证。');
  } else if (target) {
    await readTarget(target);
    console.log('指定资源的有界只读测试完成；不代表整个飞书空间均可访问。');
  } else {
    console.log('SKIP 内容读取：尚未填写 testUrl。认证成功不代表文档权限已通过。');
  }
} catch (error) {
  process.stderr.write(`${error instanceof SafeError ? error.message : '检测失败：MCP 握手、工具契约或网络请求未通过；未输出原始异常及秘密。'}\n`);
  process.exitCode = 1;
} finally {
  await client?.close().catch(() => {});
  await transport?.close().catch(() => {});
  clearTimeout(deadline);
}
