import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { AgentError, invalid } from './errors.mjs';
import { readJson, writeJson } from './storage.mjs';

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const fields = ['name', 'endpoint', 'transport', 'authMode', 'token', 'timeoutMs', 'tools'];
const bounded = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.trim().length <= max;
function publicEntry(entry) {
  const { token, ...visible } = entry;
  return { ...visible, hasToken: Boolean(token), status: 'reserved' };
}
/** Reservation metadata only. There is deliberately no transport, tool discovery or execution path. */
export class McpReservationStore {
  constructor(directory, roles) { this.file = join(directory, 'mcp-connections.json'); this.roles = roles; }
  read() {
    const value = readJson(this.file, { schemaVersion: 1, items: [] });
    if (value?.schemaVersion !== 1 || !Array.isArray(value.items)) throw new AgentError(503, 'storageReadFailed', 'MCP预留配置无法读取，未覆盖。');
    return value;
  }
  list() { return { items: this.read().items.map(publicEntry), runtimeEnabled: false }; }
  save(input, id = null) {
    if (!object(input) || Object.keys(input).some(key => ![...fields, ...(id ? ['version'] : [])].includes(key))) invalid('MCP预留配置字段无效。');
    const data = this.read();
    const current = id === null ? null : data.items.find(item => item.id === id);
    if (id !== null && !current) throw new AgentError(404, 'mcpNotFound', 'MCP预留配置不存在。');
    if (current && (!Number.isSafeInteger(input.version) || input.version < 1)) invalid('请提交当前版本。');
    if (current && current.version !== input.version) throw new AgentError(409, 'mcpVersionConflict', 'MCP预留配置版本已变化，请重新加载。');
    if (!current && data.items.length >= 20) throw new AgentError(409, 'mcpLimit', '最多保存20个MCP预留连接。');
    if (!bounded(input.name, 100) || !bounded(input.endpoint, 1000) || input.transport !== 'streamable-http' || !['none', 'bearer'].includes(input.authMode)) invalid('请填写名称、有效地址及支持的认证方式。');
    let url;
    try { url = new URL(input.endpoint.trim()); } catch { invalid('MCP地址格式无效。'); }
    if (url.username || url.password || url.search || url.hash || (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))) invalid('MCP仅支持HTTPS或本机HTTP，地址不得携带用户名、密码、查询参数或片段。');
    const endpoint = url.href;
    if (typeof input.token !== 'string' || input.token.trim().length > 4096 || /[\r\n]/.test(input.token)) invalid('Token格式或长度无效。');
    let token = input.authMode === 'bearer' ? input.token.trim() : '';
    if (input.authMode === 'bearer' && !token) {
      if (current?.authMode === 'bearer' && current.endpoint === endpoint && current.token) token = current.token;
      else invalid('Bearer认证需要Token；修改地址时必须明确填写新Token。');
    }
    if (!Number.isInteger(input.timeoutMs) || input.timeoutMs < 1000 || input.timeoutMs > 60000) invalid('超时须为1000至60000毫秒。');
    if (!Array.isArray(input.tools) || input.tools.length > 30) invalid('最多声明30项工具授权。');
    const roleIds = new Set(this.roles.list().items.map(role => role.id));
    const tools = input.tools.map(tool => {
      if (!object(tool) || Object.keys(tool).some(key => !['name', 'roleIds', 'access', 'paid', 'approvalRequired'].includes(key)) || !bounded(tool.name, 100) || !/^[A-Za-z0-9_.:-]+$/.test(tool.name) || !['read', 'write'].includes(tool.access) || typeof tool.paid !== 'boolean' || tool.approvalRequired !== true || !Array.isArray(tool.roleIds) || tool.roleIds.length > 20 || new Set(tool.roleIds).size !== tool.roleIds.length || tool.roleIds.some(id => !roleIds.has(id))) invalid('工具声明或角色授权无效，须保留人工确认。');
      return { name: tool.name, roleIds: [...tool.roleIds], access: tool.access, paid: tool.paid, approvalRequired: true };
    });
    if (new Set(tools.map(tool => tool.name)).size !== tools.length) invalid('工具名称不能重复。');
    const now = new Date().toISOString();
    const entry = { id: current?.id ?? randomUUID(), version: (current?.version ?? 0) + 1, name: input.name.trim(), endpoint, transport: 'streamable-http', authMode: input.authMode, token, timeoutMs: input.timeoutMs, tools, status: 'reserved', createdAt: current?.createdAt ?? now, updatedAt: now };
    if (current) data.items[data.items.indexOf(current)] = entry; else data.items.push(entry);
    writeJson(this.file, data);
    return publicEntry(entry);
  }
}
