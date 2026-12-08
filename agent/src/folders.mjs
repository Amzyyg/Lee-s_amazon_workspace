import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { AgentError, invalid } from './errors.mjs';
import { readJson, writeJson } from './storage.mjs';

// Flat conversation folders are plain metadata groups, not filesystem access: a folder never changes a
// session's model, scope, data access or content, and it grants no tool or permission.
const FOLDER_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const MAX_NAME = 60;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function folderName(input) {
  if (!object(input) || Object.keys(input).some(key => key !== 'name')) invalid('文件夹只接受名称。');
  if (typeof input.name !== 'string' || !input.name.trim() || input.name.trim().length > MAX_NAME) invalid('文件夹名称需为1到60个字符。');
  return input.name.trim();
}

/** Lazy JSON store for folder records. Reading an empty store creates no file. */
export class FolderStore {
  constructor(directory) { this.file = join(directory, 'folders.json'); }
  read() {
    const data = readJson(this.file, { schemaVersion: 1, folders: [] });
    if (!object(data) || !Array.isArray(data.folders) || data.folders.some(folder => !object(folder) || typeof folder.id !== 'string')) throw new AgentError(503, 'storageReadFailed', '文件夹文件无法读取，未以空数据覆盖。');
    return data;
  }
  list() { return { folders: this.read().folders.map(folder => ({ ...folder })) }; }
  find(id) {
    if (typeof id !== 'string' || !FOLDER_ID.test(id)) return null;
    return this.read().folders.find(folder => folder.id === id) ?? null;
  }
  create(input) {
    const name = folderName(input);
    const data = this.read();
    const now = new Date().toISOString();
    const folder = { id: `folder-${randomUUID()}`, name, createdAt: now, updatedAt: now };
    data.folders.push(folder);
    writeJson(this.file, data);
    return { folder: { ...folder } };
  }
  rename(id, input) {
    if (typeof id !== 'string' || !FOLDER_ID.test(id)) invalid('文件夹ID无效。');
    const name = folderName(input);
    const data = this.read();
    const folder = data.folders.find(item => item.id === id);
    if (!folder) throw new AgentError(404, 'folderNotFound', '文件夹不存在。');
    folder.name = name;
    folder.updatedAt = new Date().toISOString();
    writeJson(this.file, data);
    return { folder: { ...folder } };
  }
}

/** Resolve a session folder reference: null stays unfiled, any non-null id must already exist. */
export function requireFolder(store, value) {
  if (value === null) return null;
  if (typeof value !== 'string' || !value.trim()) invalid('文件夹ID无效。');
  const folder = store.find(value);
  if (!folder) throw new AgentError(404, 'folderNotFound', '文件夹不存在。');
  return folder.id;
}
