import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { AgentError } from './errors.mjs';

export function readJson(file, missing) {
  try { return JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); }
  catch (error) {
    if (error.code === 'ENOENT') return missing;
    throw new AgentError(503, 'storageReadFailed', '本地数据文件无法读取；未使用空数据覆盖。');
  }
}
export function writeJson(file, value) {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
    renameSync(temporary, file);
  } catch {
    throw new AgentError(503, 'storageWriteFailed', '本地保存失败，请重新读取确认状态后再操作。');
  } finally { rmSync(temporary, { force: true }); }
}
