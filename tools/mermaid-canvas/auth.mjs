import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
const scrypt = promisify(scryptCallback);
const digest = value => createHash('sha256').update(value).digest('hex');
const SESSION_MS = 8 * 60 * 60 * 1000;
const RATE_MS = 15 * 60 * 1000;
const COOKIE = 'mermaid_viewer';
export class AccessError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const same = (a, b) => { const aa = Buffer.from(a), bb = Buffer.from(b); return aa.length === bb.length && timingSafeEqual(aa, bb); };

export function validateCloudConfig(config) {
  if (!config || config.mode !== 'cloud-readonly') throw new Error('Cloud config requires mode=cloud-readonly.');
  const origin = new URL(config.publicOrigin);
  if (config.listenHost && !['127.0.0.1', '0.0.0.0'].includes(config.listenHost)) throw new Error('Invalid listenHost.');
  if (!['http:', 'https:'].includes(origin.protocol) || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) throw new Error('Invalid publicOrigin.');
  if (origin.protocol === 'http:' && config.allowInsecureHttp !== true) throw new Error('HTTP requires explicit allowInsecureHttp.');
  if (typeof config.viewer?.username !== 'string' || !/^[A-Za-z0-9_-]{1,48}$/.test(config.viewer.username)) throw new Error('Invalid viewer username.');
  if (!/^[a-f0-9]{32}$/.test(config.viewer.salt) || !/^[a-f0-9]{64}$/.test(config.viewer.passwordHash) || !/^[a-f0-9]{64}$/.test(config.apiKeyHash)) throw new Error('Missing or invalid credential hashes.');
  return origin.origin;
}

export async function passwordHash(password, salt) {
  return (await scrypt(password, salt, 32, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 })).toString('hex');
}

export function createCloudAuth(config) {
  const publicOrigin = validateCloudConfig(config);
  const secure = publicOrigin.startsWith('https:');
  const sessions = new Map();
  const failures = new Map();
  let checking = 0;
  const cookie = (value, seconds) => `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${seconds}${secure ? '; Secure' : ''}`;
  const sessionId = req => req.headers.cookie?.split(';').map(x => x.trim()).find(x => x.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  const prune = () => {
    const now = Date.now();
    for (const [id, expires] of sessions) if (expires <= now) sessions.delete(id);
    for (const [ip, record] of failures) if (record.until <= now) failures.delete(ip);
  };
  function authorize(req) {
    if (req.headers.authorization) {
      const match = /^Bearer ([A-Za-z0-9_-]{32,200})$/.exec(req.headers.authorization);
      if (!match || !same(digest(match[1]), config.apiKeyHash)) throw new AccessError(401, 'API 密钥无效。');
      return 'api';
    }
    const value = sessionId(req);
    if (!value || !/^[a-f0-9]{64}$/.test(value)) return null;
    const key = digest(value), expires = sessions.get(key);
    if (!expires || expires <= Date.now()) { sessions.delete(key); return null; }
    return 'viewer';
  }
  async function login(body, ip) {
    prune();
    if (typeof body.username !== 'string' || typeof body.password !== 'string' || body.username.length > 64 || body.password.length > 256) throw new AccessError(400, '账号或密码格式不正确。');
    const entry = failures.get(ip) ?? { count: 0, until: Date.now() + RATE_MS };
    if (entry.count >= 5 || (failures.size >= 2000 && !failures.has(ip)) || checking >= 2) throw new AccessError(429, '尝试过于频繁，请稍后再试。');
    entry.count++; failures.set(ip, entry);
    checking++;
    let actual;
    try { actual = await passwordHash(body.password, config.viewer.salt); } finally { checking--; }
    if (!same(actual, config.viewer.passwordHash) || !same(body.username, config.viewer.username)) throw new AccessError(401, '账号或密码不正确。');
    failures.delete(ip);
    if (sessions.size >= 1000) throw new AccessError(429, '会话数量已达上限，请稍后再试。');
    const value = randomBytes(32).toString('hex');
    sessions.set(digest(value), Date.now() + SESSION_MS);
    return cookie(value, SESSION_MS / 1000);
  }
  function logout(req) {
    const value = sessionId(req);
    if (value) sessions.delete(digest(value));
    return cookie('', 0);
  }
  return { publicOrigin, authorize, login, logout };
}
