import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes, createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { createCloudAuth, AccessError } from './auth.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const MAX_BYTES = 256 * 1024;
const MAX_DEPTH = 10;
const MAX_ENTRIES = 2000;
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.woff': 'font/woff' };
const revision = content => createHash('sha256').update(content).digest('hex');

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = (status, message) => { throw new HttpError(status, message); };

function validName(name) {
  if (typeof name !== 'string' || !name || name.length > 100 || name !== name.trim() || /[\x00-\x1f\x7f<>:"/\\|?*]/u.test(name) || name.startsWith('.') || /[. ]$/.test(name) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) {
    fail(400, '名称不能为空，也不能包含路径、隐藏文件名或系统保留字符。');
  }
  return name;
}

function partsOf(relative, allowRoot = false) {
  if (allowRoot && relative === '') return [];
  if (typeof relative !== 'string' || relative.length > 1000 || relative.includes('\\')) fail(400, '无效路径。');
  const parts = relative.split('/');
  if (parts.length > MAX_DEPTH) fail(400, `目录最多 ${MAX_DEPTH} 层。`);
  parts.forEach(validName);
  return parts;
}

async function resolveData(root, relative, kind = 'file') {
  const parts = partsOf(relative, kind === 'directory');
  if (kind === 'file' && !relative.toLowerCase().endsWith('.mmd')) fail(400, '仅支持 .mmd 画布文件。');
  let current = root;
  for (let i = 0; i < parts.length; i++) {
    current = path.join(current, parts[i]);
    const stat = await fs.lstat(current);
    if (stat.isSymbolicLink()) fail(403, '不允许访问符号链接或目录联接。');
    if (i < parts.length - 1 && !stat.isDirectory()) fail(400, '路径中存在非目录项。');
    if (i === parts.length - 1 && (kind === 'directory' ? !stat.isDirectory() : !stat.isFile())) fail(400, '文件类型不正确。');
  }
  return current;
}

async function readCanvas(root, relative) {
  const filename = await resolveData(root, relative);
  const stat = await fs.stat(filename);
  if (stat.size > MAX_BYTES) fail(413, '单张画布不得超过 256 KB。');
  const raw = await fs.readFile(filename);
  if (raw.byteLength > MAX_BYTES) fail(413, '单张画布不得超过 256 KB。');
  return { path: relative, content: raw.toString('utf8'), revision: revision(raw) };
}

async function getTree(root) {
  let count = 0;
  const walk = async (relative = '', depth = 0) => {
    const entries = await fs.readdir(path.join(root, relative), { withFileTypes: true });
    const result = [];
    for (const item of entries) {
      if (item.isSymbolicLink() || item.name.startsWith('.') || (!item.isDirectory() && !item.name.toLowerCase().endsWith('.mmd'))) continue;
      if (++count > MAX_ENTRIES) fail(413, '画布库超过 2000 个目录或文件，请拆分整理。');
      const name = item.name;
      const itemPath = relative ? `${relative}/${name}` : name;
      if (item.isDirectory()) {
        if (depth >= MAX_DEPTH) fail(413, '目录层级超出限制。');
        // Re-check each directory so a pre-existing junction is never followed.
        await resolveData(root, itemPath, 'directory');
        result.push({ name, path: itemPath, type: 'folder', children: await walk(itemPath, depth + 1) });
      } else if (item.isFile()) {
        result.push({ name: name.slice(0, -4), path: itemPath, type: 'canvas' });
      }
    }
    return result.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name, 'zh-CN', { numeric: true }) : a.type === 'folder' ? -1 : 1));
  };
  return walk();
}

function sendJson(res, status, value, headers = {}) {
  const body = JSON.stringify(value);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(body);
}

async function bodyJson(req, maxBytes = MAX_BYTES * 2) {
  if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') fail(415, '需要 application/json。');
  let bytes = 0;
  const chunks = [];
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > maxBytes) fail(413, '请求内容过大。');
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!value || Array.isArray(value) || typeof value !== 'object') fail(400, '请求必须是对象。');
    return value;
  } catch (error) {
    if (error instanceof HttpError) throw error;
    fail(400, 'JSON 格式不正确。');
  }
}

function checkedContent(value) {
  if (typeof value !== 'string') fail(400, '画布内容必须为文本。');
  if (Buffer.byteLength(value, 'utf8') > MAX_BYTES) fail(413, '单张画布不得超过 256 KB。');
  return value;
}

async function serveStatic(req, res, directory, relative) {
  if (relative.includes('\\') || relative.split('/').some(p => p === '..' || p.startsWith('.')) || relative.includes('\0')) fail(403, '禁止访问此资源。');
  const base = await fs.realpath(directory);
  const filename = await fs.realpath(path.join(base, relative));
  if (!filename.startsWith(base + path.sep)) fail(403, '禁止越界访问。');
  const type = mime[path.extname(filename)];
  if (!type) fail(404, '资源不存在。');
  const raw = await fs.readFile(filename);
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': raw.byteLength, 'Cache-Control': relative.endsWith('.html') ? 'no-store' : 'no-cache' });
  res.end(req.method === 'HEAD' ? undefined : raw);
}

export async function startServer({ port = 47831, dataDir = path.join(ROOT, 'data'), cloudConfig = null } = {}) {
  const cloud = cloudConfig ? createCloudAuth(cloudConfig) : null;
  const listenHost = cloud ? (cloudConfig.listenHost || '0.0.0.0') : '127.0.0.1';
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('无效端口。');
  await fs.mkdir(dataDir, { recursive: true });
  if ((await fs.lstat(dataDir)).isSymbolicLink()) throw new Error('数据根目录不能是符号链接。');
  const dataRoot = await fs.realpath(dataDir);
  const token = randomBytes(24).toString('hex');
  let origin;
  let mutation = Promise.resolve();
  const serialize = task => {
    const next = mutation.then(task, task);
    mutation = next.catch(() => {});
    return next;
  };

  const server = http.createServer(async (req, res) => {
    res.setHeader('Content-Security-Policy', CSP);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    try {
      const allowedOrigins = cloud ? [origin, cloud.publicOrigin] : [origin];
      if (!allowedOrigins.some(value => new URL(value).host === req.headers.host)) fail(403, '不接受此 Host。');
      if ((req.headers.origin && !allowedOrigins.includes(req.headers.origin)) || req.headers['sec-fetch-site'] === 'cross-site') fail(403, '不接受跨站请求。');
      const url = new URL(req.url, origin);
      const route = decodeURIComponent(url.pathname);
      const method = req.method;
      if (!['GET', 'HEAD', 'POST', 'PUT'].includes(method)) fail(405, '不支持此操作。');
      if (method === 'GET' && route === '/api/health') {
        return sendJson(res, 200, { app: 'local-mermaid-canvas', status: 'ok', mode: cloud ? 'cloud-readonly' : 'local', host: listenHost });
      }
      if (cloud && (method === 'GET' || method === 'HEAD') && ['/login', '/login.html', '/login.js', '/styles.css'].includes(route)) {
        const file = route === '/login' || route === '/login.html' ? 'login.html' : route.slice(1);
        return await serveStatic(req, res, path.join(ROOT, 'public'), file);
      }
      if (cloud && method === 'POST' && route === '/api/login') {
        const body = await bodyJson(req, 8192);
        const cookie = await cloud.login(body, req.socket.remoteAddress);
        return sendJson(res, 200, { readOnly: true }, { 'Set-Cookie': cookie });
      }
      if (cloud && method === 'POST' && route === '/api/logout') {
        return sendJson(res, 200, { ok: true }, { 'Set-Cookie': cloud.logout(req) });
      }
      const role = cloud ? cloud.authorize(req) : 'local';
      if (cloud && !role) {
        if ((method === 'GET' || method === 'HEAD') && ['/', '/index.html'].includes(route)) {
          res.writeHead(302, { Location: '/login', 'Cache-Control': 'no-store' }); return res.end();
        }
        fail(401, '请先登录，或使用有效的 API 密钥。');
      }
      if (method === 'POST' || method === 'PUT') {
        if (cloud) {
          if (role !== 'api') fail(403, '网页会话只读。修改必须使用独立 API 密钥。');
        } else if (req.headers['x-canvas-token'] !== token) fail(403, '会话已更新，请刷新页面后重试。');
      }
      if (method === 'GET' && route === '/api/session') {
        return sendJson(res, 200, { app: 'local-mermaid-canvas', version: '1.1.0', mode: cloud ? 'cloud-readonly' : 'local', readOnly: !!cloud, ...(cloud ? {} : { token }), storage: 'data/', maxBytes: MAX_BYTES });
      }
      if (method === 'GET' && route === '/api/tree') {
        return sendJson(res, 200, { entries: await getTree(dataRoot) });
      }
      if (method === 'GET' && route === '/api/canvas') {
        const canvas = await readCanvas(dataRoot, url.searchParams.get('path'));
        const etag = `"${canvas.revision}"`;
        if (req.headers['if-none-match'] === etag) {
          res.writeHead(304, { ETag: etag, 'Cache-Control': 'no-cache' });
          return res.end();
        }
        return sendJson(res, 200, canvas, { ETag: etag });
      }
      if (method === 'POST' && (route === '/api/folders' || route === '/api/canvas')) {
        const body = await bodyJson(req);
        const result = await serialize(async () => {
          const parent = body.parent ?? '';
          const folder = await resolveData(dataRoot, parent, 'directory');
          let name = validName(body.name);
          if (route === '/api/canvas' && !name.toLowerCase().endsWith('.mmd')) name += '.mmd';
          validName(name);
          const relative = parent ? `${parent}/${name}` : name;
          partsOf(relative);
          const filename = path.join(folder, name);
          if (route === '/api/folders') {
            await fs.mkdir(filename);
            return { path: relative };
          }
          const content = checkedContent(body.content);
          await fs.writeFile(filename, content, { flag: 'wx', encoding: 'utf8' });
          return { path: relative, content, revision: revision(content) };
        });
        return sendJson(res, 201, result);
      }
      if (method === 'PUT' && route === '/api/canvas') {
        const body = await bodyJson(req);
        const content = checkedContent(body.content);
        if (typeof body.revision !== 'string' || !body.revision) fail(400, '保存时必须提供原文件版本。');
        const result = await serialize(async () => {
          const existing = await readCanvas(dataRoot, body.path);
          if (body.revision !== existing.revision) fail(409, '磁盘文件已被修改。你的草稿仍保留，请先处理版本冲突。');
          const filename = await resolveData(dataRoot, body.path);
          const temporary = path.join(path.dirname(filename), `.save-${randomBytes(8).toString('hex')}.tmp`);
          try {
            await fs.writeFile(temporary, content, { flag: 'wx', encoding: 'utf8' });
            // Detect edits made outside this server while the new file was being prepared.
            const latest = await readCanvas(dataRoot, body.path);
            if (latest.revision !== body.revision) fail(409, '保存期间磁盘文件发生变化，请先处理版本冲突。');
            await fs.rename(temporary, filename);
          } finally {
            await fs.unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; });
          }
          return { path: body.path, content, revision: revision(content) };
        });
        return sendJson(res, 200, result);
      }
      if (method === 'GET' || method === 'HEAD') {
        if (route === '/' || route === '/index.html') return await serveStatic(req, res, path.join(ROOT, 'public'), 'index.html');
        if (route === '/app.js' || route === '/styles.css') return await serveStatic(req, res, path.join(ROOT, 'public'), route.slice(1));
        if (route.startsWith('/vendor/mermaid/')) return await serveStatic(req, res, path.join(ROOT, 'node_modules', 'mermaid', 'dist'), route.slice('/vendor/mermaid/'.length));
      }
      fail(404, '文件或接口不存在。');
    } catch (error) {
      if (res.headersSent) return res.end();
      const status = error.status ?? ({ ENOENT: 404, EEXIST: 409, ENOTDIR: 400, EISDIR: 400, EACCES: 403, EPERM: 403 }[error.code]) ?? (error instanceof URIError ? 400 : 500);
      const message = error instanceof HttpError || error instanceof AccessError ? error.message : ({ 404: '文件不存在，可能已被外部移动。', 409: '同名文件或文件夹已存在。', 400: '无效路径或请求。', 403: '没有权限访问此文件。' }[status] ?? '操作失败，请查看本地服务终端。');
      if (status === 500) console.error('[canvas]', error);
      sendJson(res, status, { error: message });
    }
  });
  server.requestTimeout = 15_000;
  server.headersTimeout = 10_000;
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, listenHost, () => {
      origin = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });
  return { server, origin, dataRoot, close: () => new Promise((resolve, reject) => { server.close(error => error ? reject(error) : resolve()); server.closeIdleConnections(); }) };
}

const invokedPath = process.argv[1] ? await fs.realpath(path.resolve(process.argv[1])).catch(() => null) : null;
if (invokedPath === await fs.realpath(fileURLToPath(import.meta.url))) {
  try {
    await fs.access(path.join(ROOT, 'node_modules', 'mermaid', 'dist', 'mermaid.esm.min.mjs'));
    const cloudConfig = process.env.MERMAID_CANVAS_CONFIG ? JSON.parse((await fs.readFile(process.env.MERMAID_CANVAS_CONFIG, 'utf8')).replace(/^\uFEFF/, '')) : null;
    const app = await startServer({ port: Number(process.env.MERMAID_CANVAS_PORT ?? 47831), dataDir: process.env.MERMAID_CANVAS_DATA || path.join(ROOT, 'data'), cloudConfig });
    console.log(`\nMermaid 画布已启动\n地址：${cloudConfig?.publicOrigin || app.origin}\n文件：${app.dataRoot}\nPID：${process.pid}\n模式：${cloudConfig ? '网页登录只读，独立 API 密钥写入' : '仅本机读写'}\n不连接 OA、Agent 或数据库。\n`);
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => app.close().then(() => process.exit(0)));
  } catch (error) {
    if (error.code === 'EADDRINUSE') console.error('端口已被占用；未关闭其他程序。请更换 MERMAID_CANVAS_PORT 后启动。');
    else if (error.code === 'ENOENT') console.error('缺少本地 Mermaid 依赖，请在工具目录运行 npm ci。');
    else console.error(error);
    process.exitCode = 1;
  }
}
