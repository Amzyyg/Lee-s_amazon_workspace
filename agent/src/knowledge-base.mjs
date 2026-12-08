import { createHash, randomUUID } from 'node:crypto';
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { AgentError } from './errors.mjs';
import { readJson, writeJson } from './storage.mjs';
import { normalizeEmbeddingEndpoint, requestEmbeddings } from './embedding-client.mjs';

// Bounded local knowledge base: plain-text documents, explicit staged embedding
// generations and cosine search. This module never seeds demo data, never parses
// PDF/Office files, never calls a provider unless an explicit reindex/search was
// requested, and never returns document bodies, vectors or secrets in overviews.

export const SUPPORTED_EXTENSIONS = Object.freeze(['.md', '.txt', '.csv', '.json', '.mmd']);
const UNSUPPORTED_EXTENSIONS = Object.freeze(['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.rtf', '.odt']);
export const KNOWLEDGE_BASE_LIMITS = Object.freeze({
  maxDocuments: 200,
  maxDocumentCharacters: 120_000,
  maxTotalCharacters: 2_000_000,
  maxChunks: 2_500,
  maxBatch: 16,
  maxDimensions: 8_192,
  chunkCharacters: 1_000,
  chunkOverlap: 100,
});
export const DEFAULT_SEARCH_LIMIT = 6;
export const MAX_SEARCH_LIMIT = 12;
const MAX_QUERY_CHARACTERS = 4_000;

const CATALOG_FILE = 'knowledge-base.json';
const INDEX_FILE = 'knowledge-index.json';
const INDEX_STATE_FILE = 'knowledge-index-state.json';
const EMPTY_EMBEDDING = Object.freeze({ enabled: false, baseUrl: '', modelId: '', dimensions: null, apiKey: '' });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function invalid(message) {
  throw new AgentError(400, 'invalidInput', message);
}
function now() {
  return new Date().toISOString();
}
function requireObject(value, message) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid(message);
  return value;
}
function requireText(value, field, max) {
  if (typeof value !== 'string') invalid(`${field}必须是文本。`);
  const text = value.trim();
  if (!text || text.length > max) invalid(`${field}不能为空或超过${max}字符。`);
  return text;
}
function requireBoolean(value, field) {
  if (typeof value !== 'boolean') invalid(`${field}必须是布尔值。`);
  return value;
}
function requireInteger(value, field, min, max) {
  if (!Number.isSafeInteger(value) || value < min || value > max) invalid(`${field}不在允许范围（${min}-${max}）内。`);
  return value;
}
function currentVersion(document) {
  const version = document.versions?.find(row => row.version === document.currentVersion);
  if (!version) throw new AgentError(503, 'knowledgeBaseInvalid', '知识库文档记录缺少当前版本；请检查本地数据文件。');
  return version;
}
function hasLoneSurrogate(text) {
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      index += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) return true;
  }
  return false;
}
function documentName(value) {
  if (typeof value !== 'string') invalid('文档名称必须是文本。');
  const name = value.trim();
  if (!name || name.length > 200) invalid('文档名称不能为空或超过200字符。');
  if (/[\u0000-\u001f\u007f/\\:]/.test(name) || name === '.' || name === '..') invalid('文档名称必须是安全的叶文件名，不能包含路径分隔符、盘符或控制字符。');
  return name;
}
function documentContent(value) {
  if (typeof value !== 'string') invalid('文档内容必须是UTF-8文本。');
  if (!value.trim()) invalid('文档内容不能为空。');
  if (value.length > KNOWLEDGE_BASE_LIMITS.maxDocumentCharacters) invalid(`单个文档不能超过${KNOWLEDGE_BASE_LIMITS.maxDocumentCharacters}字符，未截断保存。`);
  if (value.includes('\u0000')) invalid('文档内容包含空字节，无法作为UTF-8文本导入。');
  if (/[\u0001-\u0008\u000b\u000c\u000e-\u001f]/.test(value)) invalid('文档内容包含二进制控制字符，无法作为UTF-8文本导入。');
  if (hasLoneSurrogate(value)) invalid('文档内容不是有效UTF-8文本。');
  return value;
}
function extensionOf(name) {
  const dot = name.lastIndexOf('.');
  return dot <= 0 ? '' : name.slice(dot).toLowerCase();
}
function digest(value) {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}
function embeddingUsable(config) {
  return Boolean(config?.enabled && config?.baseUrl && config?.modelId && config?.apiKey);
}
function embeddingFingerprint(config) {
  return digest([
    config?.baseUrl ?? '',
    config?.modelId ?? '',
    config?.dimensions === null || config?.dimensions === undefined ? '' : String(config.dimensions),
    embeddingUsable(config) ? 'usable' : 'unusable',
  ].join('\n'));
}
function sourceFingerprint(catalog) {
  const rows = [];
  for (const document of catalog.documents) {
    if (document.retired) continue;
    const version = currentVersion(document);
    rows.push([document.id, document.libraryId, document.currentVersion, version.sha256, version.name].join(':'));
  }
  rows.sort();
  return digest(rows.join('\n'));
}
// Deterministic ~1000-character chunks with 100-character overlap; a chunk never
// splits a surrogate pair and the last chunk always carries the document tail.
export function chunkContent(content) {
  const chunks = [];
  const { chunkCharacters, chunkOverlap } = KNOWLEDGE_BASE_LIMITS;
  let start = 0;
  while (start < content.length) {
    let end = Math.min(content.length, start + chunkCharacters);
    if (end < content.length && end > start) {
      const code = content.charCodeAt(end - 1);
      if (code >= 0xd800 && code <= 0xdbff) end -= 1;
    }
    if (end <= start) end = Math.min(content.length, start + chunkCharacters);
    const text = content.slice(start, end);
    if (text.trim()) chunks.push(text);
    if (end >= content.length) break;
    const next = end - chunkOverlap;
    start = next > start ? next : end;
  }
  return chunks;
}
function cosine(left, right) {
  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;
  for (let index = 0; index < left.length; index += 1) {
    dot += left[index] * right[index];
    leftNorm += left[index] * left[index];
    rightNorm += right[index] * right[index];
  }
  if (!(leftNorm > 0) || !(rightNorm > 0)) return null;
  const value = dot / (Math.sqrt(leftNorm) * Math.sqrt(rightNorm));
  return Number.isFinite(value) ? value : null;
}
function compareScored(left, right) {
  if (right.score !== left.score) return right.score - left.score;
  if (left.chunk.documentId !== right.chunk.documentId) return left.chunk.documentId < right.chunk.documentId ? -1 : 1;
  return left.chunk.chunkIndex - right.chunk.chunkIndex;
}
function catalogShapeError() {
  return new AgentError(503, 'knowledgeBaseInvalid', '知识库数据文件格式无效；未使用空数据覆盖。');
}
function isStoredLibrary(value) {
  return Boolean(value) && typeof value.id === 'string' && typeof value.name === 'string' && typeof value.enabled === 'boolean';
}
function isStoredDocument(value) {
  return Boolean(value) && typeof value.id === 'string' && typeof value.libraryId === 'string' && Number.isSafeInteger(value.currentVersion)
    && value.currentVersion >= 1 && Array.isArray(value.versions) && value.versions.length >= 1 && typeof value.retired === 'boolean';
}

export class KnowledgeBaseStore {
  constructor(directory, options = {}) {
    if (typeof directory !== 'string' || !directory) throw new Error('KNOWLEDGE_BASE_DIRECTORY_REQUIRED');
    const settings = options ?? {};
    this.directory = directory;
    this.catalogFile = join(directory, CATALOG_FILE);
    this.indexFile = join(directory, INDEX_FILE);
    this.stateFile = join(directory, INDEX_STATE_FILE);
    // An injected fake transport is used verbatim; otherwise the runtime fetch is
    // resolved at execution time, never captured or called here.
    this.fetchImpl = typeof settings.fetch === 'function' ? settings.fetch : null;
    this.job = null;
    this.queries = new Set();
    this.closed = false;
  }

  #transport() {
    return this.fetchImpl ?? (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null);
  }

  #assertOpen() {
    if (this.closed) throw new AgentError(503, 'knowledgeBaseClosed', '知识库模块已关闭。');
  }

  #assertIdle() {
    if (this.job) throw new AgentError(409, 'knowledgeBaseBusy', '索引任务进行中，请等待完成或取消后再修改知识库。');
  }

  #readCatalog() {
    const stored = readJson(this.catalogFile, null);
    if (stored === null) return { schemaVersion: 1, revision: 0, libraries: [], documents: [], embedding: { ...EMPTY_EMBEDDING } };
    if (!stored || typeof stored !== 'object' || !Number.isSafeInteger(stored.revision) || stored.revision < 0
      || !Array.isArray(stored.libraries) || !Array.isArray(stored.documents) || !stored.embedding || typeof stored.embedding !== 'object'
      || !stored.libraries.every(isStoredLibrary) || !stored.documents.every(isStoredDocument)) throw catalogShapeError();
    return stored;
  }

  #readState() {
    const stored = readJson(this.stateFile, null);
    if (stored === null) return null;
    if (!stored || typeof stored !== 'object' || !['indexing', 'ready', 'failed', 'cancelled'].includes(stored.status)) {
      throw new AgentError(503, 'knowledgeIndexStateInvalid', '知识库索引状态文件格式无效。');
    }
    return stored;
  }

  #readIndexMeta() {
    const stored = readJson(this.indexFile, null);
    if (stored === null) return null;
    const valid = stored && typeof stored === 'object'
      && typeof stored.generationId === 'string' && UUID.test(stored.generationId)
      && stored.vectorFile === `knowledge-index-vectors-${stored.generationId}.json`
      && typeof stored.indexedAt === 'string' && typeof stored.modelId === 'string' && typeof stored.endpoint === 'string'
      && typeof stored.configFingerprint === 'string' && typeof stored.sourceFingerprint === 'string'
      && Number.isSafeInteger(stored.dimensions) && stored.dimensions >= 1
      && Array.isArray(stored.chunks)
      && stored.chunks.every(chunk => chunk && typeof chunk.id === 'string' && typeof chunk.documentId === 'string'
        && Number.isSafeInteger(chunk.documentVersion) && typeof chunk.libraryId === 'string' && typeof chunk.title === 'string'
        && Number.isSafeInteger(chunk.chunkIndex) && typeof chunk.text === 'string');
    if (!valid) throw new AgentError(503, 'knowledgeIndexInvalid', '知识库索引文件格式无效；请重新建立索引。');
    if (!existsSync(join(this.directory, stored.vectorFile))) throw new AgentError(503, 'knowledgeIndexIncomplete', '知识库索引向量文件缺失；请重新建立索引。');
    return stored;
  }

  #readGeneration() {
    const meta = this.#readIndexMeta();
    if (!meta) throw new AgentError(409, 'knowledgeIndexMissing', '尚未建立可检索的向量索引。');
    const stored = readJson(join(this.directory, meta.vectorFile), null);
    if (!stored || stored.generationId !== meta.generationId || !Number.isSafeInteger(stored.dimensions) || !Array.isArray(stored.vectors)) {
      throw new AgentError(503, 'knowledgeIndexIncomplete', '知识库索引文件不完整；请重新建立索引。');
    }
    return { meta, vectors: stored.vectors };
  }

  #writeState(state) {
    writeJson(this.stateFile, { schemaVersion: 1, ...state });
  }

  #tryWriteState(state) {
    try { this.#writeState(state); } catch { /* contained: background jobs must never reject on state persistence */ }
  }

  #checkRevision(catalog, input) {
    requireObject(input, '知识库写入需要完整请求体。');
    if (input.revision !== catalog.revision) throw new AgentError(409, 'knowledgeBaseConflict', '知识库已更新，请重新加载后再保存。');
  }

  #embeddingView(config) {
    return {
      enabled: config.enabled === true,
      baseUrl: config.baseUrl ?? '',
      modelId: config.modelId ?? '',
      dimensions: config.dimensions ?? null,
      hasKey: Boolean(config.apiKey),
      configured: Boolean(config.baseUrl && config.modelId && config.apiKey),
    };
  }

  #documentBase(document) {
    const version = currentVersion(document);
    return {
      id: document.id,
      libraryId: document.libraryId,
      version: document.currentVersion,
      name: version.name,
      characters: version.characters,
      sha256: version.sha256,
      createdAt: document.createdAt,
      updatedAt: document.updatedAt,
    };
  }

  // A generation is usable only when both the embedding configuration and the exact
  // live source set (ids, libraries, current versions, names, hashes) still match.
  // Library enablement is intentionally excluded: it is a search-time filter, so
  // enabling or disabling a library never forces a paid re-embed. Source matching
  // covers libraryId reassignment, renames, content/version changes, retirement and
  // newly added documents.
  #decorate(catalog, meta) {
    const fingerprint = embeddingFingerprint(catalog.embedding);
    const source = sourceFingerprint(catalog);
    const configCompatible = Boolean(meta) && meta.configFingerprint === fingerprint;
    const compatible = configCompatible && meta.sourceFingerprint === source;
    const counts = new Map();
    if (compatible) {
      for (const chunk of meta.chunks) {
        const key = `${chunk.documentId}:${chunk.documentVersion}`;
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }
    return { fingerprint, source, configCompatible, compatible, hasIndex: Boolean(meta), counts };
  }

  #documentView(document, decorated) {
    const base = this.#documentBase(document);
    if (document.retired) return { ...base, status: 'retired', chunkCount: 0 };
    if (!decorated.compatible) return { ...base, status: decorated.hasIndex ? 'stale' : 'pending', chunkCount: 0 };
    const count = decorated.counts.get(`${document.id}:${document.currentVersion}`) ?? 0;
    return { ...base, status: count > 0 ? 'ready' : 'stale', chunkCount: count };
  }

  // Every KnowledgeIndex key is always present; unknown published metadata is null so
  // a first job, a first failure and a cancellation-after-a-generation are honest.
  #indexView(catalog, meta, decorated) {
    const published = meta
      ? { indexedAt: meta.indexedAt, modelId: meta.modelId, dimensions: meta.dimensions }
      : { indexedAt: null, modelId: null, dimensions: null };
    const job = this.job;
    if (job) {
      return {
        status: job.cancelled ? 'cancelled' : 'indexing',
        jobId: job.id,
        completed: job.completed,
        total: job.total,
        ...published,
        error: null,
      };
    }
    if (!embeddingUsable(catalog.embedding)) {
      return { status: 'unconfigured', jobId: null, completed: 0, total: 0, indexedAt: null, modelId: null, dimensions: null, error: null };
    }
    const state = this.#readState();
    if (state && (state.status === 'failed' || state.status === 'cancelled')) {
      return {
        status: state.status,
        jobId: state.jobId ?? null,
        completed: Number.isSafeInteger(state.completed) ? state.completed : 0,
        total: Number.isSafeInteger(state.total) ? state.total : 0,
        ...published,
        error: state.status === 'failed' && state.error
          ? { code: String(state.error.code), message: String(state.error.message) }
          : null,
      };
    }
    if (state && state.status === 'indexing') {
      // Persisted in-flight state means a previous process stopped mid-index. It is
      // surfaced as interrupted and never resumed automatically.
      return {
        status: 'interrupted',
        jobId: state.jobId ?? null,
        completed: Number.isSafeInteger(state.completed) ? state.completed : 0,
        total: Number.isSafeInteger(state.total) ? state.total : 0,
        ...published,
        error: null,
      };
    }
    if (meta) {
      return { status: decorated.compatible ? 'ready' : 'needs-rebuild', jobId: null, completed: 0, total: 0, ...published, error: null };
    }
    return { status: 'needs-rebuild', jobId: null, completed: 0, total: 0, ...published, error: null };
  }

  overview() {
    const catalog = this.#readCatalog();
    const meta = this.#readIndexMeta();
    const decorated = this.#decorate(catalog, meta);
    return {
      revision: catalog.revision,
      libraries: catalog.libraries.map(library => ({
        id: library.id,
        name: library.name,
        description: descriptionOf(library),
        enabled: library.enabled === true,
        createdAt: library.createdAt,
        updatedAt: library.updatedAt,
      })),
      documents: catalog.documents.map(document => this.#documentView(document, decorated)),
      embedding: this.#embeddingView(catalog.embedding),
      index: this.#indexView(catalog, meta, decorated),
      supportedExtensions: [...SUPPORTED_EXTENSIONS],
      limits: {
        maxDocuments: KNOWLEDGE_BASE_LIMITS.maxDocuments,
        maxDocumentCharacters: KNOWLEDGE_BASE_LIMITS.maxDocumentCharacters,
        maxTotalCharacters: KNOWLEDGE_BASE_LIMITS.maxTotalCharacters,
      },
    };
  }

  document(id) {
    const catalog = this.#readCatalog();
    const document = catalog.documents.find(row => row.id === id);
    if (!document) throw new AgentError(404, 'knowledgeDocumentNotFound', '知识库文档不存在。');
    const meta = this.#readIndexMeta();
    const decorated = this.#decorate(catalog, meta);
    const version = currentVersion(document);
    return { document: { ...this.#documentView(document, decorated), content: version.content } };
  }

  saveLibrary(input, id = null) {
    this.#assertOpen();
    this.#assertIdle();
    const catalog = this.#readCatalog();
    this.#checkRevision(catalog, input);
    const name = requireText(input.name, '知识库名称', 120);
    const description = input.description === undefined ? '' : (typeof input.description === 'string' ? input.description.trim() : invalid('知识库描述必须是文本。'));
    if (description.length > 2_000) invalid('知识库描述不能超过2000字符。');
    const enabled = requireBoolean(input.enabled, '知识库启用状态');
    const stamp = now();
    if (id) {
      const library = catalog.libraries.find(row => row.id === id);
      if (!library) throw new AgentError(404, 'knowledgeLibraryNotFound', '知识库不存在。');
      Object.assign(library, { name, description, enabled, updatedAt: stamp });
    } else {
      catalog.libraries.push({ id: randomUUID(), name, description, enabled, createdAt: stamp, updatedAt: stamp });
    }
    catalog.revision += 1;
    writeJson(this.catalogFile, catalog);
    return this.overview();
  }

  deleteLibrary(id, input) {
    this.#assertOpen();
    this.#assertIdle();
    const catalog = this.#readCatalog();
    this.#checkRevision(catalog, input);
    const library = catalog.libraries.find(row => row.id === id);
    if (!library) throw new AgentError(404, 'knowledgeLibraryNotFound', '知识库不存在。');
    if (catalog.documents.some(document => document.libraryId === id && !document.retired)) {
      throw new AgentError(409, 'knowledgeLibraryNotEmpty', '该知识库仍有未停用文档，不能删除。');
    }
    catalog.libraries = catalog.libraries.filter(row => row.id !== id);
    catalog.revision += 1;
    writeJson(this.catalogFile, catalog);
    return this.overview();
  }

  saveDocument(input, id = null) {
    this.#assertOpen();
    this.#assertIdle();
    const catalog = this.#readCatalog();
    this.#checkRevision(catalog, input);
    const libraryId = requireText(input.libraryId, '所属知识库', 200);
    if (!catalog.libraries.some(row => row.id === libraryId)) throw new AgentError(404, 'knowledgeLibraryNotFound', '所属知识库不存在。');
    const name = documentName(input.name);
    const extension = extensionOf(name);
    if (!SUPPORTED_EXTENSIONS.includes(extension)) {
      if (UNSUPPORTED_EXTENSIONS.includes(extension)) throw new AgentError(400, 'unsupportedDocumentType', `不支持${extension}文件的解析与向量化，请先另存为Markdown或纯文本。`);
      throw new AgentError(400, 'unsupportedDocumentType', '仅支持 .md/.txt/.csv/.json/.mmd 纯文本文件。');
    }
    const content = documentContent(input.content);
    const existing = id === null ? null : catalog.documents.find(row => row.id === id);
    if (id !== null && !existing) throw new AgentError(404, 'knowledgeDocumentNotFound', '知识库文档不存在。');
    if (existing?.retired) throw new AgentError(409, 'knowledgeDocumentRetired', '文档已停用，不能继续编辑；请新建文档。');
    const live = catalog.documents.filter(document => !document.retired && document.id !== existing?.id);
    if (!existing && live.length >= KNOWLEDGE_BASE_LIMITS.maxDocuments) invalid(`知识库最多保留${KNOWLEDGE_BASE_LIMITS.maxDocuments}篇未停用文档，未保存。`);
    const totalCharacters = live.reduce((sum, document) => sum + currentVersion(document).characters, 0);
    if (totalCharacters + content.length > KNOWLEDGE_BASE_LIMITS.maxTotalCharacters) {
      throw new AgentError(400, 'knowledgeTotalCharactersExceeded', `知识库文本总量不能超过${KNOWLEDGE_BASE_LIMITS.maxTotalCharacters}字符，未截断保存。`);
    }
    const stamp = now();
    const sha256 = digest(content);
    if (existing) {
      existing.versions.push({
        version: existing.currentVersion + 1,
        name,
        characters: content.length,
        sha256,
        content,
        createdAt: stamp,
        updatedAt: stamp,
      });
      existing.currentVersion += 1;
      existing.libraryId = libraryId;
      existing.updatedAt = stamp;
    } else {
      catalog.documents.push({
        id: randomUUID(),
        libraryId,
        currentVersion: 1,
        createdAt: stamp,
        updatedAt: stamp,
        retired: false,
        retiredAt: null,
        versions: [{ version: 1, name, characters: content.length, sha256, content, createdAt: stamp, updatedAt: stamp }],
      });
    }
    catalog.revision += 1;
    writeJson(this.catalogFile, catalog);
    return this.overview();
  }

  deleteDocument(id, input) {
    this.#assertOpen();
    this.#assertIdle();
    const catalog = this.#readCatalog();
    this.#checkRevision(catalog, input);
    const document = catalog.documents.find(row => row.id === id);
    if (!document) throw new AgentError(404, 'knowledgeDocumentNotFound', '知识库文档不存在。');
    if (!document.retired) {
      const stamp = now();
      document.retired = true;
      document.retiredAt = stamp;
      document.updatedAt = stamp;
      catalog.revision += 1;
      writeJson(this.catalogFile, catalog);
    }
    return this.overview();
  }

  saveEmbedding(input) {
    this.#assertOpen();
    this.#assertIdle();
    const catalog = this.#readCatalog();
    this.#checkRevision(catalog, input);
    const previous = catalog.embedding ?? { ...EMPTY_EMBEDDING };
    const enabled = requireBoolean(input.enabled, '向量服务启用状态');
    const endpoint = normalizeEmbeddingEndpoint(input.baseUrl);
    const modelId = requireText(input.modelId, '向量模型ID', 200);
    if (/[\u0000-\u001f\u007f]/.test(modelId)) invalid('向量模型ID包含控制字符。');
    const dimensions = input.dimensions === null || input.dimensions === undefined
      ? null
      : requireInteger(input.dimensions, '向量维度', 1, KNOWLEDGE_BASE_LIMITS.maxDimensions);
    const endpointChanged = (previous.baseUrl ?? '') !== endpoint;
    let apiKey = previous.apiKey ?? '';
    if (typeof input.apiKey === 'string') {
      const supplied = input.apiKey.trim();
      if (supplied) {
        if (supplied.length > 8_192 || /[\r\n]/.test(supplied)) invalid('API Key格式无效。');
        apiKey = supplied;
      } else if (endpointChanged) {
        throw new AgentError(400, 'embeddingKeyRequired', '更换向量服务地址时必须重新填写API Key。');
      }
    } else if (input.apiKey !== undefined) {
      invalid('API Key格式无效。');
    } else if (endpointChanged) {
      throw new AgentError(400, 'embeddingKeyRequired', '更换向量服务地址时必须重新填写API Key。');
    }
    if (enabled && !apiKey) throw new AgentError(400, 'embeddingKeyRequired', '启用向量检索前必须填写API Key。');
    catalog.embedding = { enabled, baseUrl: endpoint, modelId, dimensions, apiKey };
    catalog.revision += 1;
    writeJson(this.catalogFile, catalog);
    return this.overview();
  }

  #plan(catalog) {
    const chunks = [];
    const documents = catalog.documents.filter(document => !document.retired).sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));
    for (const document of documents) {
      const version = currentVersion(document);
      chunkContent(version.content).forEach((text, chunkIndex) => {
        chunks.push({
          documentId: document.id,
          documentVersion: document.currentVersion,
          libraryId: document.libraryId,
          title: version.name,
          chunkIndex,
          text,
        });
      });
    }
    return { chunks, sourceFingerprint: sourceFingerprint(catalog) };
  }

  startReindex(input) {
    this.#assertOpen();
    this.#assertIdle();
    const catalog = this.#readCatalog();
    this.#checkRevision(catalog, input);
    if (input.confirmed !== true) invalid('建立向量索引可能产生费用，需要显式确认。');
    const config = catalog.embedding;
    if (!embeddingUsable(config)) throw new AgentError(409, 'knowledgeEmbeddingUnconfigured', '请先完整配置并启用独立的向量服务。');
    const plan = this.#plan(catalog);
    if (plan.chunks.length === 0) throw new AgentError(409, 'knowledgeIndexEmpty', '没有可索引的未停用文档。');
    if (plan.chunks.length > KNOWLEDGE_BASE_LIMITS.maxChunks) {
      throw new AgentError(400, 'knowledgeChunkLimit', `分块总数超过${KNOWLEDGE_BASE_LIMITS.maxChunks}，未开始索引也未截断。`);
    }
    const job = {
      id: randomUUID(),
      controller: new AbortController(),
      cancelled: false,
      completed: 0,
      total: plan.chunks.length,
      settled: null,
    };
    const snapshot = {
      endpoint: config.baseUrl,
      modelId: config.modelId,
      apiKey: config.apiKey,
      dimensions: config.dimensions,
      configFingerprint: embeddingFingerprint(config),
    };
    this.#writeState({
      status: 'indexing',
      jobId: job.id,
      completed: 0,
      total: job.total,
      indexedAt: null,
      modelId: snapshot.modelId,
      dimensions: snapshot.dimensions,
      error: null,
    });
    this.job = job;
    const running = this.#runJob(job, plan, snapshot);
    job.settled = running.finally(() => { if (this.job === job) this.job = null; });
    return this.overview();
  }

  #publish(job, plan, snapshot, vectors, dimensions) {
    const catalog = this.#readCatalog();
    if (job.cancelled) throw new AgentError(499, 'requestAborted', '索引任务已取消。');
    if (embeddingFingerprint(catalog.embedding) !== snapshot.configFingerprint || sourceFingerprint(catalog) !== plan.sourceFingerprint) {
      throw new AgentError(409, 'knowledgeSourceChanged', '文档或向量配置在索引期间发生变化，未发布本次索引。');
    }
    const generationId = randomUUID();
    const indexedAt = now();
    const vectorFile = `knowledge-index-vectors-${generationId}.json`;
    // Vectors are written first under a generation-specific name; the metadata file
    // is the atomic publish point. A cancelled/failed job never replaces it.
    writeJson(join(this.directory, vectorFile), { schemaVersion: 1, generationId, dimensions, vectors });
    const chunks = plan.chunks.map(chunk => ({ ...chunk, id: randomUUID() }));
    const previous = this.#readIndexMeta();
    writeJson(this.indexFile, {
      schemaVersion: 1,
      generationId,
      vectorFile,
      indexedAt,
      endpoint: snapshot.endpoint,
      modelId: snapshot.modelId,
      dimensions,
      configFingerprint: snapshot.configFingerprint,
      sourceFingerprint: plan.sourceFingerprint,
      chunks,
    });
    if (previous && previous.vectorFile !== vectorFile) {
      try { rmSync(join(this.directory, previous.vectorFile), { force: true }); } catch { /* stale generation file only */ }
    }
    return { generationId, indexedAt, dimensions };
  }

  async #runJob(job, plan, snapshot) {
    const vectors = [];
    let dimensions = null;
    let published = null;
    let failure = null;
    try {
      for (let offset = 0; offset < plan.chunks.length; offset += KNOWLEDGE_BASE_LIMITS.maxBatch) {
        if (job.cancelled) throw new AgentError(499, 'requestAborted', '索引任务已取消。');
        const batch = plan.chunks.slice(offset, offset + KNOWLEDGE_BASE_LIMITS.maxBatch);
        const result = await requestEmbeddings({
          fetch: this.#transport(),
          endpoint: snapshot.endpoint,
          apiKey: snapshot.apiKey,
          modelId: snapshot.modelId,
          inputs: batch.map(chunk => chunk.text),
          signal: job.controller.signal,
          expectedDimensions: snapshot.dimensions,
        });
        if (job.cancelled) throw new AgentError(499, 'requestAborted', '索引任务已取消。');
        if (dimensions === null) dimensions = result.dimensions;
        else if (result.dimensions !== dimensions) throw new AgentError(502, 'embeddingDimensionMismatch', '向量维度在索引期间不一致；未发布。');
        vectors.push(...result.vectors);
        job.completed += batch.length;
        this.#tryWriteState({
          status: 'indexing',
          jobId: job.id,
          completed: job.completed,
          total: job.total,
          indexedAt: null,
          modelId: snapshot.modelId,
          dimensions,
          error: null,
        });
      }
      published = this.#publish(job, plan, snapshot, vectors, dimensions);
    } catch (error) {
      failure = error;
    }
    if (!failure && published) {
      this.#tryWriteState({
        status: 'ready',
        jobId: job.id,
        completed: job.total,
        total: job.total,
        indexedAt: published.indexedAt,
        modelId: snapshot.modelId,
        dimensions: published.dimensions,
        error: null,
      });
      return;
    }
    const cancelled = job.cancelled || job.controller.signal.aborted || (failure instanceof AgentError && failure.code === 'requestAborted');
    if (cancelled) {
      this.#tryWriteState({
        status: 'cancelled',
        jobId: job.id,
        completed: job.completed,
        total: job.total,
        indexedAt: null,
        modelId: snapshot.modelId,
        dimensions,
        error: null,
      });
      return;
    }
    const agentError = failure instanceof AgentError ? failure : new AgentError(503, 'knowledgeIndexFailed', '索引任务失败；未发布部分结果。');
    this.#tryWriteState({
      status: 'failed',
      jobId: job.id,
      completed: job.completed,
      total: job.total,
      indexedAt: null,
      modelId: snapshot.modelId,
      dimensions,
      error: { code: agentError.code, message: agentError.message },
    });
  }

  cancelReindex() {
    const job = this.job;
    if (job) {
      job.cancelled = true;
      try { job.controller.abort(); } catch { /* already aborted */ }
      this.#tryWriteState({
        status: 'cancelled',
        jobId: job.id,
        completed: job.completed,
        total: job.total,
        indexedAt: null,
        modelId: null,
        dimensions: null,
        error: null,
      });
    }
    return this.overview();
  }

  // Search is refused after close() and only ever runs against a generation whose
  // status is exactly 'ready'. The pre-flight check below refuses every other state
  // before any provider call; the post-await re-check reports the same states without
  // claiming a call was avoided, because the single query embedding already happened.
  async search(input, options = {}) {
    this.#assertOpen();
    requireObject(input, '向量检索需要完整请求体。');
    const query = typeof input.query === 'string' ? input.query.trim() : '';
    if (!query || query.length > MAX_QUERY_CHARACTERS) invalid(`检索问题不能为空或超过${MAX_QUERY_CHARACTERS}字符。`);
    if (input.confirmed !== true) invalid('向量检索可能产生费用，需要显式确认。');
    const limit = input.limit === undefined || input.limit === null
      ? DEFAULT_SEARCH_LIMIT
      : requireInteger(input.limit, '返回条数', 1, MAX_SEARCH_LIMIT);
    const catalog = this.#readCatalog();
    const config = catalog.embedding;
    if (!embeddingUsable(config)) throw new AgentError(409, 'knowledgeEmbeddingUnconfigured', '向量检索尚未配置或未启用。');
    const { meta, vectors } = this.#readGeneration();
    this.#assertSearchable(catalog, meta);
    this.#validateVectors(meta, vectors);
    const external = options?.signal ?? null;
    if (external?.aborted) throw new AgentError(499, 'requestAborted', '请求已取消。');
    const controller = new AbortController();
    const relayAbort = () => controller.abort();
    external?.addEventListener('abort', relayAbort, { once: true });
    // Tracked so close() can abort the single in-flight query transport.
    this.queries.add(controller);
    let embedded;
    try {
      embedded = await requestEmbeddings({
        fetch: this.#transport(),
        endpoint: config.baseUrl,
        apiKey: config.apiKey,
        modelId: config.modelId,
        inputs: [query],
        signal: controller.signal,
        expectedDimensions: config.dimensions,
      });
    } finally {
      this.queries.delete(controller);
      external?.removeEventListener('abort', relayAbort);
    }
    this.#assertOpen();
    if (embedded.dimensions !== meta.dimensions) {
      throw new AgentError(409, 'knowledgeIndexIncompatible', '查询向量维度与已建立索引不一致，请重新建立索引。');
    }
    // Configuration, source set, library enablement and generation identity are
    // re-checked after the await: a disabled library, edited document, retired
    // document or published rebuild never releases stale snippets.
    const current = this.#readCatalog();
    const currentMeta = this.#readIndexMeta();
    this.#assertSearchable(current, currentMeta, true);
    if (!currentMeta || currentMeta.generationId !== meta.generationId) {
      throw new AgentError(409, 'knowledgeIndexChanged', '向量索引在检索期间被重建，本次结果未返回。');
    }
    const queryVector = embedded.vectors[0];
    const scored = [];
    for (const candidate of this.#candidates(current, meta, vectors)) {
      const score = cosine(candidate.vector, queryVector);
      if (score === null) continue;
      scored.push({ ...candidate, score });
    }
    scored.sort(compareScored);
    const items = scored.slice(0, limit).map(({ chunk, score }) => ({
      id: chunk.id,
      documentId: chunk.documentId,
      documentVersion: chunk.documentVersion,
      libraryId: chunk.libraryId,
      title: chunk.title,
      chunkIndex: chunk.chunkIndex,
      text: chunk.text,
      score,
    }));
    return {
      query,
      semantic: true,
      modelId: meta.modelId,
      dimensions: meta.dimensions,
      indexedAt: meta.indexedAt,
      items,
    };
  }

  // Only a 'ready' generation may be searched. needs-rebuild (config or source drift)
  // is reported as incompatible; indexing/failed/cancelled/interrupted as not-ready.
  // The prior vectors always stay on disk for recovery. `paidQuery` distinguishes the
  // pre-flight call (no provider request yet, so the message may say so) from the
  // post-await call (one query embedding already completed, so it must not).
  #assertSearchable(catalog, meta, paidQuery = false) {
    const decorated = this.#decorate(catalog, meta);
    const index = this.#indexView(catalog, meta, decorated);
    if (index.status === 'ready') return decorated;
    const suffix = paidQuery
      ? '文档内容、向量配置或索引任务在检索期间发生变化，本次结果未返回（查询向量请求已完成）；请先成功重建索引。'
      : null;
    if (index.status === 'needs-rebuild') {
      throw new AgentError(409, 'knowledgeIndexIncompatible', suffix
        ?? '文档内容或向量配置与已建立索引不一致，本次未检索也未发起付费请求；请先成功重建索引。');
    }
    throw new AgentError(409, 'knowledgeIndexNotReady', suffix
      ?? `当前向量索引状态为${index.status}，本次未检索也未发起付费请求；请先成功重建索引。`);
  }

  #validateVectors(meta, vectors) {
    if (vectors.length !== meta.chunks.length) {
      throw new AgentError(503, 'knowledgeIndexIncomplete', '知识库索引文件不完整；请重新建立索引。');
    }
    for (const vector of vectors) {
      if (!Array.isArray(vector) || vector.length !== meta.dimensions || vector.some(value => typeof value !== 'number' || !Number.isFinite(value))) {
        throw new AgentError(503, 'knowledgeIndexCorrupt', '知识库索引向量数据损坏；请重新建立索引。');
      }
    }
  }

  #candidates(catalog, meta, vectors) {
    const libraries = new Map(catalog.libraries.map(library => [library.id, library]));
    const documents = new Map(catalog.documents.map(document => [document.id, document]));
    const result = [];
    for (let index = 0; index < meta.chunks.length; index += 1) {
      const chunk = meta.chunks[index];
      const document = documents.get(chunk.documentId);
      if (!document || document.retired || document.currentVersion !== chunk.documentVersion) continue;
      const library = libraries.get(document.libraryId);
      if (!library || library.enabled !== true) continue;
      result.push({ chunk, vector: vectors[index] });
    }
    return result;
  }

  async whenIdle() {
    while (this.job) {
      const job = this.job;
      await job.settled.catch(() => {});
      if (this.job === job) break;
    }
  }

  close() {
    this.closed = true;
    const job = this.job;
    if (job && !job.cancelled) {
      job.cancelled = true;
      try { job.controller.abort(); } catch { /* already aborted */ }
      this.#tryWriteState({
        status: 'cancelled',
        jobId: job.id,
        completed: job.completed,
        total: job.total,
        indexedAt: null,
        modelId: null,
        dimensions: null,
        error: null,
      });
    }
    // Abort any outstanding query transport so no promise is left stranded; the store
    // files themselves are untouched by close().
    for (const controller of this.queries) {
      try { controller.abort(); } catch { /* already aborted */ }
    }
    this.queries.clear();
  }
}

function descriptionOf(library) {
  return typeof library.description === 'string' ? library.description : '';
}
