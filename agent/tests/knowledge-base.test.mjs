import assert from 'node:assert/strict';
import test from 'node:test';
import { EventEmitter } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AgentError, publicError } from '../src/errors.mjs';
import { KnowledgeBaseStore, chunkContent } from '../src/knowledge-base.mjs';
import { knowledgeBaseRoutes } from '../src/knowledge-base-routes.mjs';
import { normalizeEmbeddingEndpoint, requestEmbeddings } from '../src/embedding-client.mjs';

const DIMS = 3;
const KEY = 'sk-knowledge-secret-value';
const ENDPOINT = 'https://embed.example/v1';

function temp(t) {
  const dir = mkdtempSync(join(process.env.PI_SCRATCH_DIR || tmpdir(), 'agent-kb-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function okJson(value) {
  return new Response(JSON.stringify(value), { status: 200, headers: { 'content-type': 'application/json' } });
}
function payloadFor(inputs, dims = DIMS) {
  const data = inputs.map((text, index) => ({ object: 'embedding', index, embedding: vectorFor(text, dims) }));
  return { object: 'list', data: [...data].reverse(), model: 'fake-embed' };
}
function vectorFor(text, dims = DIMS) {
  const base = text.includes('QUERY') || text.includes('ALPHA') ? [1, 0, 0] : text.includes('BETA') ? [0, 1, 0] : [0, 0, 1];
  const vector = base.slice(0, dims);
  while (vector.length < dims) vector.push(0);
  return vector;
}
// Records the real request and answers with reversed `data` rows, so the store must
// honour each row's `index` instead of the array order.
function recordingFetch(record) {
  return async (url, init) => {
    const body = JSON.parse(init.body);
    record.push({ url, init, body });
    return okJson(payloadFor(body.input));
  };
}
function fixture(t, fetchImpl) {
  const dir = temp(t);
  const record = [];
  const kb = new KnowledgeBaseStore(dir, { fetch: fetchImpl ?? recordingFetch(record) });
  const created = kb.saveLibrary({ revision: 0, name: '运营资料', description: '内部资料', enabled: true });
  const libraryId = created.libraries[0].id;
  const view = kb.saveEmbedding({ revision: created.revision, enabled: true, baseUrl: ENDPOINT, modelId: 'fake-embed', dimensions: DIMS, apiKey: KEY });
  return { dir, kb, record, libraryId, revision: view.revision };
}
function addDocument(kb, libraryId, name, content) {
  const view = kb.saveDocument({ revision: kb.overview().revision, libraryId, name, content });
  return { view, documentId: view.documents.at(-1).id };
}
function storedState(dir) {
  return JSON.parse(readFileSync(join(dir, 'knowledge-index-state.json'), 'utf8'));
}

test('empty reads create no files and report an unconfigured bounded catalog', t => {
  const dir = temp(t);
  const kb = new KnowledgeBaseStore(dir);
  const view = kb.overview();
  assert.deepEqual(readdirSync(dir), [], 'overview must not create any file');
  assert.equal(view.revision, 0);
  assert.deepEqual(view.libraries, []);
  assert.deepEqual(view.documents, []);
  assert.deepEqual(view.embedding, { enabled: false, baseUrl: '', modelId: '', dimensions: null, hasKey: false, configured: false });
  assert.equal(view.index.status, 'unconfigured');
  assert.deepEqual(view.index, { status: 'unconfigured', jobId: null, completed: 0, total: 0, indexedAt: null, modelId: null, dimensions: null, error: null });
  assert.deepEqual(view.supportedExtensions, ['.md', '.txt', '.csv', '.json', '.mmd']);
  assert.deepEqual(view.limits, { maxDocuments: 200, maxDocumentCharacters: 120000, maxTotalCharacters: 2000000 });
  assert.throws(() => kb.document('missing-id'), error => error.code === 'knowledgeDocumentNotFound' && error.status === 404);
  assert.deepEqual(readdirSync(dir), []);
});

test('corrupt catalogs are surfaced instead of reset to empty data', t => {
  const dir = temp(t);
  writeFileSync(join(dir, 'knowledge-base.json'), '{ "revision": 3, "libraries": [', 'utf8');
  const before = readFileSync(join(dir, 'knowledge-base.json'), 'utf8');
  const kb = new KnowledgeBaseStore(dir);
  assert.throws(() => kb.overview(), error => error.status === 503 && error.code === 'storageReadFailed');
  assert.equal(readFileSync(join(dir, 'knowledge-base.json'), 'utf8'), before, 'corrupt bytes are never overwritten by a read');
});

test('libraries and documents: lazy writes, stale revisions, text limits and retired history', t => {
  const dir = temp(t);
  const kb = new KnowledgeBaseStore(dir);
  const created = kb.saveLibrary({ revision: 0, name: '运营手册', description: '', enabled: true });
  const libraryId = created.libraries[0].id;
  assert.equal(created.revision, 1);
  assert.throws(() => kb.saveLibrary({ revision: 0, name: '旧版本', description: '', enabled: true }), error => error.status === 409 && error.code === 'knowledgeBaseConflict');
  const renamed = kb.saveLibrary({ revision: 1, name: '运营手册', description: '更新', enabled: true }, libraryId);
  assert.equal(renamed.libraries[0].description, '更新');
  assert.equal(renamed.libraries[0].createdAt, created.libraries[0].createdAt);

  const base = { revision: renamed.revision, libraryId, content: '有效内容' };
  assert.throws(() => kb.saveDocument({ ...base, name: '报告.pdf' }), error => error.code === 'unsupportedDocumentType' && /pdf/.test(error.message));
  assert.throws(() => kb.saveDocument({ ...base, name: '../escape.md' }), error => error.code === 'invalidInput');
  assert.throws(() => kb.saveDocument({ ...base, name: 'x.md', content: 'a\u0000b' }), error => error.code === 'invalidInput');
  assert.throws(() => kb.saveDocument({ ...base, name: 'x.md', content: 'a'.repeat(120001) }), error => error.code === 'invalidInput');
  assert.throws(() => kb.saveDocument({ ...base, name: 'x.md', content: '   ' }), error => error.code === 'invalidInput');

  const chinese = addDocument(kb, libraryId, '昨日销量与利润.md', 'ALPHA 第一版内容');
  assert.equal(chinese.view.documents[0].name, '昨日销量与利润.md');
  assert.equal(chinese.view.documents[0].version, 1);
  assert.equal(chinese.view.documents[0].status, 'pending');
  assert.equal(chinese.view.documents[0].characters, 11);
  assert.equal(chinese.view.documents[0].sha256.length, 64);

  const edited = kb.saveDocument({ revision: chinese.view.revision, libraryId, name: '昨日销量与利润.md', content: 'ALPHA 第二版内容' }, chinese.documentId);
  const record = edited.documents.find(row => row.id === chinese.documentId);
  assert.equal(record.version, 2);
  assert.equal(record.characters, 11);
  assert.equal(record.status, 'pending');
  const detail = kb.document(chinese.documentId);
  assert.equal(detail.document.version, 2);
  assert.equal(detail.document.content, 'ALPHA 第二版内容');

  const retired = kb.deleteDocument(chinese.documentId, { revision: edited.revision });
  const retiredRecord = retired.documents.find(row => row.id === chinese.documentId);
  assert.equal(retiredRecord.status, 'retired');
  assert.equal(retiredRecord.version, 2);
  assert.equal(retiredRecord.chunkCount, 0);
  assert.equal(kb.document(chinese.documentId).document.content, 'ALPHA 第二版内容', 'retiring never erases the retained text');
  assert.throws(() => kb.saveDocument({ revision: retired.revision, libraryId, name: '昨日销量与利润.md', content: 'again' }, chinese.documentId), error => error.code === 'knowledgeDocumentRetired');
  const deleted = kb.deleteLibrary(libraryId, { revision: retired.revision });
  assert.deepEqual(deleted.libraries, []);
});

test('library deletion is refused while non-retired documents remain', t => {
  const { kb, libraryId } = fixture(t);
  addDocument(kb, libraryId, 'a.md', 'ALPHA');
  assert.throws(() => kb.deleteLibrary(libraryId, { revision: kb.overview().revision }), error => error.status === 409 && error.code === 'knowledgeLibraryNotEmpty');
});

test('document count and total character limits reject instead of truncating', t => {
  const countDir = temp(t);
  const countStore = new KnowledgeBaseStore(countDir);
  const countLibrary = countStore.saveLibrary({ revision: 0, name: '上限', description: '', enabled: true });
  const countLibraryId = countLibrary.libraries[0].id;
  let view = countLibrary;
  for (let index = 1; index <= 200; index += 1) {
    view = countStore.saveDocument({ revision: view.revision, libraryId: countLibraryId, name: `d${index}.md`, content: `第${index}条` });
  }
  assert.equal(view.documents.length, 200);
  assert.throws(() => countStore.saveDocument({ revision: view.revision, libraryId: countLibraryId, name: 'd201.md', content: 'x' }), error => error.code === 'invalidInput');

  const charsDir = temp(t);
  const charsStore = new KnowledgeBaseStore(charsDir);
  const charsLibrary = charsStore.saveLibrary({ revision: 0, name: '字符上限', description: '', enabled: true });
  const charsLibraryId = charsLibrary.libraries[0].id;
  let charsView = charsLibrary;
  for (let index = 1; index <= 16; index += 1) {
    charsView = charsStore.saveDocument({ revision: charsView.revision, libraryId: charsLibraryId, name: `big${index}.md`, content: `${index}`.padStart(6, '0') + 'x'.repeat(119994) });
  }
  assert.equal(charsView.documents.length, 16);
  assert.throws(() => charsStore.saveDocument({ revision: charsView.revision, libraryId: charsLibraryId, name: 'big17.md', content: 'x'.repeat(80001) }), error => error.status === 400 && error.code === 'knowledgeTotalCharactersExceeded');
});

test('embedding configuration normalizes endpoints and exposes only hasKey', t => {
  const dir = temp(t);
  const kb = new KnowledgeBaseStore(dir);
  assert.equal(normalizeEmbeddingEndpoint('https://embed.example/v1'), `${ENDPOINT}/embeddings`);
  assert.equal(normalizeEmbeddingEndpoint('https://embed.example/v1/embeddings'), `${ENDPOINT}/embeddings`);
  assert.equal(normalizeEmbeddingEndpoint('http://127.0.0.1:8080/v1'), 'http://127.0.0.1:8080/v1/embeddings');
  assert.throws(() => normalizeEmbeddingEndpoint('http://embed.example/v1'), error => error.code === 'invalidInput');
  assert.throws(() => normalizeEmbeddingEndpoint('https://user:pass@embed.example/v1'), error => error.code === 'invalidInput');
  assert.throws(() => normalizeEmbeddingEndpoint('https://embed.example/v1?x=1'), error => error.code === 'invalidInput');
  assert.throws(() => normalizeEmbeddingEndpoint('https://embed.example/v1#frag'), error => error.code === 'invalidInput');

  const saved = kb.saveEmbedding({ revision: 0, enabled: true, baseUrl: 'https://embed.example/v1/', modelId: 'fake-embed', dimensions: DIMS, apiKey: KEY });
  assert.deepEqual(saved.embedding, { enabled: true, baseUrl: `${ENDPOINT}/embeddings`, modelId: 'fake-embed', dimensions: DIMS, hasKey: true, configured: true });
  assert.equal(JSON.stringify(saved).includes(KEY), false, 'the raw key never leaves the private store');
  assert.equal(JSON.stringify(saved).includes('sk-'), false);
  assert.throws(() => kb.saveEmbedding({ revision: saved.revision, enabled: true, baseUrl: 'https://other.example/v1', modelId: 'fake-embed', dimensions: DIMS }), error => error.code === 'embeddingKeyRequired');
  const retained = kb.saveEmbedding({ revision: saved.revision, enabled: true, baseUrl: `${ENDPOINT}/embeddings`, modelId: 'fake-embed', dimensions: DIMS });
  assert.equal(retained.embedding.hasKey, true, 'an unchanged endpoint keeps the stored key');
  const changed = kb.saveEmbedding({ revision: retained.revision, enabled: true, baseUrl: 'https://other.example/v1', modelId: 'fake-embed', dimensions: DIMS, apiKey: 'sk-second-secret' });
  assert.equal(changed.embedding.baseUrl, 'https://other.example/v1/embeddings');
  assert.equal(JSON.stringify(changed).includes('sk-second-secret'), false);

  const emptyDir = temp(t);
  const empty = new KnowledgeBaseStore(emptyDir);
  assert.throws(() => empty.saveEmbedding({ revision: 0, enabled: true, baseUrl: ENDPOINT, modelId: 'fake-embed', dimensions: null, apiKey: '   ' }), error => error.code === 'embeddingKeyRequired');
  const disabled = empty.saveEmbedding({ revision: 0, enabled: false, baseUrl: ENDPOINT, modelId: 'fake-embed', dimensions: null, apiKey: KEY });
  assert.equal(disabled.embedding.enabled, false);
  assert.equal(disabled.embedding.configured, true);
  assert.equal(disabled.index.status, 'unconfigured');
});

test('the transport posts the OpenAI-compatible payload once and honours row indexes', async () => {
  const record = [];
  const fetchImpl = recordingFetch(record);
  const result = await requestEmbeddings({
    fetch: fetchImpl,
    endpoint: `${ENDPOINT}/embeddings`,
    apiKey: KEY,
    modelId: 'fake-embed',
    inputs: ['ALPHA one', 'BETA two'],
  });
  assert.equal(record.length, 1);
  assert.equal(record[0].url, `${ENDPOINT}/embeddings`);
  assert.equal(record[0].init.method, 'POST');
  assert.equal(record[0].init.redirect, 'error');
  assert.equal(record[0].init.headers.authorization, `Bearer ${KEY}`);
  assert.deepEqual(record[0].body, { model: 'fake-embed', input: ['ALPHA one', 'BETA two'], encoding_format: 'float' });
  assert.deepEqual(result.vectors, [[1, 0, 0], [0, 1, 0]], 'out-of-order rows are re-ordered by their index');
  assert.equal(result.dimensions, DIMS);

  await assert.rejects(requestEmbeddings({ fetch: fetchImpl, endpoint: `${ENDPOINT}/embeddings`, apiKey: KEY, modelId: 'fake-embed', inputs: ['ALPHA'], expectedDimensions: 4 }), error => error.code === 'embeddingDimensionMismatch');
});

test('the transport rejects malformed, duplicated, non-finite and mismatched embeddings', async () => {
  const call = data => requestEmbeddings({
    fetch: async () => okJson({ object: 'list', data }),
    endpoint: `${ENDPOINT}/embeddings`,
    apiKey: KEY,
    modelId: 'fake-embed',
    inputs: ['a', 'b'],
  });
  await assert.rejects(call([{ index: 0, embedding: [1, 0] }]), error => error.code === 'embeddingInvalidResponse');
  await assert.rejects(call([{ index: 0, embedding: [1, 0] }, { index: 0, embedding: [1, 0] }]), error => error.code === 'embeddingInvalidResponse');
  await assert.rejects(call([{ index: 0, embedding: [1, 0] }, { index: 1, embedding: [Number.NaN, 0] }]), error => error.code === 'embeddingInvalidResponse');
  await assert.rejects(call([{ index: 0, embedding: [1, 0] }, { index: 1, embedding: [1, 0, 0] }]), error => error.code === 'embeddingDimensionMismatch');
  await assert.rejects(call([{ index: 0, embedding: [] }, { index: 1, embedding: [1] }]), error => error.code === 'embeddingInvalidResponse');
  await assert.rejects(requestEmbeddings({ fetch: async () => new Response('not json', { status: 200 }), endpoint: `${ENDPOINT}/embeddings`, apiKey: KEY, modelId: 'fake-embed', inputs: ['a'] }), error => error.code === 'embeddingInvalidResponse');
});

test('transport errors are sanitized and never retried', async () => {
  const key = 'sk-upstream-secret';
  const bodies = [];
  const fetchImpl = async () => {
    bodies.push('requested');
    return new Response(`SECRET_UPSTREAM_BODY ${key}`, { status: 500 });
  };
  await assert.rejects(
    requestEmbeddings({ fetch: fetchImpl, endpoint: `${ENDPOINT}/embeddings`, apiKey: key, modelId: 'fake-embed', inputs: ['document text'] }),
    error => {
      assert.equal(error.status, 502);
      assert.equal(error.code, 'embeddingProviderRejected');
      assert.equal(/SECRET_UPSTREAM_BODY|document text|sk-upstream-secret/.test(error.message), false);
      return true;
    },
  );
  assert.equal(bodies.length, 1, 'a failed paid call is never retried automatically');

  const abortRecord = [];
  const abortFetch = async () => {
    abortRecord.push('requested');
    return new Response(JSON.stringify({ object: 'list', data: [] }), { status: 200 });
  };
  await assert.rejects(requestEmbeddings({ fetch: abortFetch, endpoint: `${ENDPOINT}/embeddings`, apiKey: KEY, modelId: 'fake-embed', inputs: ['a'] }), error => error.code === 'embeddingInvalidResponse');
  assert.equal(abortRecord.length, 1);
});

test('an aborted or timed-out request settles as a cancellation, not a paid retry', async () => {
  const controller = new AbortController();
  const pending = requestEmbeddings({
    fetch: (url, init) => new Promise((resolve, reject) => { init.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true }); }),
    endpoint: `${ENDPOINT}/embeddings`,
    apiKey: KEY,
    modelId: 'fake-embed',
    inputs: ['a'],
    signal: controller.signal,
  });
  controller.abort();
  await assert.rejects(pending, error => error.status === 499 && error.code === 'requestAborted');

  await assert.rejects(
    requestEmbeddings({
      fetch: (url, init) => new Promise((resolve, reject) => { init.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true }); }),
      endpoint: `${ENDPOINT}/embeddings`,
      apiKey: KEY,
      modelId: 'fake-embed',
      inputs: ['a'],
      timeoutMs: 25,
    }),
    error => error.code === 'embeddingTimeout',
  );
});

test('chunking is deterministic, overlapping and never splits a surrogate pair', () => {
  const text = 'a'.repeat(2500);
  const chunks = chunkContent(text);
  assert.deepEqual(chunks, chunkContent(text));
  assert.equal(chunks.length, 3);
  assert.equal(chunks[0].length, 1000);
  assert.equal(chunks[1].length, 1000);
  assert.equal(chunks[2].length, 700);
  assert.equal(chunks[0].slice(900), chunks[1].slice(0, 100));
  assert.equal(chunks[1].slice(900), chunks[2].slice(0, 100));
  assert.equal(chunks.join('').length >= text.length, true);
  const emoji = chunkContent('😀'.repeat(1500));
  for (const chunk of emoji) {
    assert.equal(/[\uD800-\uDBFF]$/.test(chunk), false);
    assert.equal(/^[\uDC00-\uDFFF]/.test(chunk), false);
  }
});

test('staged reindex publishes ready, one query embedding drives real cosine search', async t => {
  const { kb, record, libraryId } = fixture(t);
  const alpha = addDocument(kb, libraryId, 'ALPHA规则.md', 'ALPHA 运营规则正文。');
  const beta = addDocument(kb, libraryId, 'BETA流程.md', 'BETA 流程正文。');
  const started = kb.startReindex({ revision: beta.view.revision, confirmed: true });
  assert.equal(started.index.status, 'indexing');
  assert.equal(started.index.total, 2);
  assert.equal(started.index.jobId.length, 36);
  await kb.whenIdle();
  const ready = kb.overview();
  assert.equal(ready.index.status, 'ready');
  assert.equal(ready.index.modelId, 'fake-embed');
  assert.equal(ready.index.dimensions, DIMS);
  assert.equal(ready.index.error, null);
  assert.match(ready.index.indexedAt, /^\d{4}-\d{2}-\d{2}T/);
  for (const document of ready.documents) {
    assert.equal(document.status, 'ready');
    assert.equal(document.chunkCount, 1);
  }
  assert.equal(record.length, 1, 'exactly one batch request for two small documents');
  assert.equal(record[0].body.input.length, 2);

  const result = await kb.search({ query: 'QUERY 关键词', limit: 12, confirmed: true });
  assert.equal(record.length, 2, 'one query embedding per search');
  assert.equal(record[1].body.input.length, 1);
  assert.equal(result.semantic, true);
  assert.equal(result.query, 'QUERY 关键词');
  assert.equal(result.modelId, 'fake-embed');
  assert.equal(result.dimensions, DIMS);
  assert.equal(result.indexedAt, ready.index.indexedAt);
  assert.equal(result.items.length, 2);
  assert.equal(result.items[0].documentId, alpha.documentId);
  assert.equal(result.items[0].documentVersion, 1);
  assert.equal(result.items[0].chunkIndex, 0);
  assert.equal(result.items[0].libraryId, libraryId);
  assert.equal(result.items[0].title, 'ALPHA规则.md');
  assert.equal(result.items[0].text, 'ALPHA 运营规则正文。');
  assert.equal(Math.abs(result.items[0].score - 1) < 1e-9, true);
  assert.equal(result.items[1].documentId, beta.documentId);
  assert.equal(result.items[1].score, 0);

  const limited = await kb.search({ query: 'QUERY', limit: 1, confirmed: true });
  assert.equal(limited.items.length, 1);
  await assert.rejects(kb.search({ query: 'QUERY', limit: 13, confirmed: true }), error => error.code === 'invalidInput');
  await assert.rejects(kb.search({ query: 'QUERY', limit: 0, confirmed: true }), error => error.code === 'invalidInput');
  await assert.rejects(kb.search({ query: 'QUERY' }), error => error.code === 'invalidInput');
  await assert.rejects(kb.search({ query: '', confirmed: true }), error => error.code === 'invalidInput');
});

test('cancelling reindex aborts the real fetch and preserves the published index', async t => {
  const { dir, kb, record, libraryId } = fixture(t);
  addDocument(kb, libraryId, 'ALPHA规则.md', 'ALPHA 运营规则正文。');
  await (async () => { kb.startReindex({ revision: kb.overview().revision, confirmed: true }); await kb.whenIdle(); })();
  const before = readFileSync(join(dir, 'knowledge-index.json'), 'utf8');
  addDocument(kb, libraryId, 'BETA流程.md', 'BETA 流程正文。');

  let aborted = false;
  let fetchStarted = false;
  kb.fetchImpl = async (url, init) => {
    fetchStarted = true;
    return new Promise((resolve, reject) => {
      init.signal.addEventListener('abort', () => { aborted = true; reject(new Error('aborted')); }, { once: true });
    });
  };
  const view = kb.overview();
  const running = kb.startReindex({ revision: view.revision, confirmed: true });
  assert.equal(running.index.status, 'indexing');
  assert.equal(running.index.total, 2);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(fetchStarted, true);
  assert.throws(() => kb.startReindex({ revision: view.revision, confirmed: true }), error => error.code === 'knowledgeBaseBusy');
  assert.throws(() => kb.saveLibrary({ revision: view.revision, name: '忙时写入', description: '', enabled: true }), error => error.code === 'knowledgeBaseBusy');
  const cancelled = kb.cancelReindex();
  assert.equal(cancelled.index.status, 'cancelled');
  await kb.whenIdle();
  assert.equal(aborted, true, 'cancel aborts the in-flight transport');
  assert.equal(kb.overview().index.status, 'cancelled');
  assert.equal(storedState(dir).status, 'cancelled');
  assert.equal(readFileSync(join(dir, 'knowledge-index.json'), 'utf8'), before, 'the previous generation is not replaced');
  // Non-ready status rejects before any provider call and leaves the prior generation
  // bytes untouched for recovery; a successful rebuild restores search.
  const publishedAt = JSON.parse(before).indexedAt;
  const cancelledView = kb.overview();
  assert.equal(cancelledView.documents[0].status, 'stale', 'a cancelled rebuild leaves live documents stale');
  assert.equal(cancelledView.index.indexedAt, publishedAt, 'cancelled state reports the prior published timestamp, not a new one');
  kb.fetchImpl = recordingFetch(record);
  await assert.rejects(kb.search({ query: 'QUERY', confirmed: true }), error => error.status === 409 && error.code === 'knowledgeIndexNotReady');
  assert.equal(record.length, 1, 'a rejected search makes no provider call');
  assert.equal(readFileSync(join(dir, 'knowledge-index.json'), 'utf8'), before, 'cancel never rewrites the prior generation');
  kb.startReindex({ revision: kb.overview().revision, confirmed: true });
  await kb.whenIdle();
  assert.equal(kb.overview().index.status, 'ready');
  const result = await kb.search({ query: 'QUERY', confirmed: true });
  assert.equal(result.items.length, 2, 'the rebuilt generation covers both live documents');
  assert.equal(record.length, 3, 'one rebuild batch plus one query embedding, no paid retry');
});

test('failed reindex publishes nothing, keeps the prior index and sanitizes errors', async t => {
  const { dir, kb, libraryId } = fixture(t);
  addDocument(kb, libraryId, 'ALPHA规则.md', 'ALPHA 运营规则正文。');
  kb.startReindex({ revision: kb.overview().revision, confirmed: true });
  await kb.whenIdle();
  const before = readFileSync(join(dir, 'knowledge-index.json'), 'utf8');
  addDocument(kb, libraryId, 'BETA流程.md', 'BETA 流程正文。');

  kb.fetchImpl = async () => new Response(`SECRET_UPSTREAM_BODY ${KEY}`, { status: 500 });
  kb.startReindex({ revision: kb.overview().revision, confirmed: true });
  await kb.whenIdle();
  const failed = kb.overview();
  assert.equal(failed.index.status, 'failed');
  assert.equal(failed.index.error.code, 'embeddingProviderRejected');
  assert.equal(/SECRET|sk-knowledge/.test(failed.index.error.message), false);
  assert.equal(readFileSync(join(dir, 'knowledge-index.json'), 'utf8'), before, 'a failed job never partially publishes');
  assert.equal(failed.index.indexedAt, JSON.parse(before).indexedAt, 'failed state reports the prior published timestamp only');
  const calls = [];
  kb.fetchImpl = async (url, init) => { calls.push(JSON.parse(init.body)); return okJson(payloadFor(JSON.parse(init.body).input)); };
  await assert.rejects(kb.search({ query: 'QUERY', confirmed: true }), error => error.status === 409 && error.code === 'knowledgeIndexNotReady');
  assert.equal(calls.length, 0, 'a failed job blocks search without a paid query embedding');
  kb.startReindex({ revision: kb.overview().revision, confirmed: true });
  await kb.whenIdle();
  assert.equal(kb.overview().index.status, 'ready');
  const result = await kb.search({ query: 'QUERY', confirmed: true });
  assert.equal(result.items.some(item => item.title === 'BETA流程.md'), true, 'a recovered rebuild indexes the new document');
  assert.equal(result.items.every(item => item.documentVersion === 1), true);
});

test('disabled libraries are filtered at search time, including mid-request changes', async t => {
  const { kb, libraryId } = fixture(t);
  const alpha = addDocument(kb, libraryId, 'ALPHA规则.md', 'ALPHA 运营规则正文。');
  kb.startReindex({ revision: kb.overview().revision, confirmed: true });
  await kb.whenIdle();
  const disabled = kb.saveLibrary({ revision: kb.overview().revision, name: '运营资料', description: '', enabled: false }, libraryId);
  assert.equal(disabled.libraries[0].enabled, false);
  assert.equal(disabled.index.status, 'ready', 'enablement does not require a rebuild');
  const empty = await kb.search({ query: 'QUERY', confirmed: true });
  assert.deepEqual(empty.items, []);

  kb.saveLibrary({ revision: kb.overview().revision, name: '运营资料', description: '', enabled: true }, libraryId);
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  kb.fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    await gate;
    return okJson(payloadFor(body.input));
  };
  const pending = kb.search({ query: 'QUERY', confirmed: true });
  await new Promise(resolve => setImmediate(resolve));
  // Change both the library enablement and the document version while the query
  // embedding is still in flight; nothing stale may be released afterwards.
  kb.saveLibrary({ revision: kb.overview().revision, name: '运营资料', description: '', enabled: false }, libraryId);
  release();
  const disabledResult = await pending;
  assert.deepEqual(disabledResult.items, [], 'library enablement is re-checked after the await');
  assert.equal(alpha.documentId.length, 36);
  // Re-enabling the same library restores snippets from the same generation: no
  // re-embed is required purely because of an enable/disable toggle.
  kb.fetchImpl = recordingFetch([]);
  const reenabled = kb.saveLibrary({ revision: kb.overview().revision, name: '运营资料', description: '', enabled: true }, libraryId);
  assert.equal(reenabled.index.status, 'ready');
  const restored = await kb.search({ query: 'QUERY', confirmed: true });
  assert.equal(restored.items.length, 1);
  assert.equal(restored.items[0].documentId, alpha.documentId);
  assert.equal(restored.items[0].documentVersion, 1);
});

test('document content, name and new-document changes force needs-rebuild before any paid search', async t => {
  const { kb, libraryId } = fixture(t);
  const alpha = addDocument(kb, libraryId, 'ALPHA规则.md', 'ALPHA 第一版正文。');
  addDocument(kb, libraryId, 'BETA流程.md', 'BETA 流程正文。');
  kb.startReindex({ revision: kb.overview().revision, confirmed: true });
  await kb.whenIdle();
  assert.equal(kb.overview().index.status, 'ready');

  const edited = kb.saveDocument({ revision: kb.overview().revision, libraryId, name: 'ALPHA规则.md', content: 'BETA 第二版正文。' }, alpha.documentId);
  const record = edited.documents.find(row => row.id === alpha.documentId);
  assert.equal(record.version, 2);
  assert.equal(record.status, 'stale');
  assert.equal(record.chunkCount, 0);
  assert.equal(edited.index.status, 'needs-rebuild', 'a content update makes the published generation unusable');
  const detail = kb.document(alpha.documentId);
  assert.equal(detail.document.version, 2);
  assert.equal(detail.document.content, 'BETA 第二版正文。');
  let calls = 0;
  kb.fetchImpl = async () => { calls += 1; throw new Error('must not be called'); };
  await assert.rejects(kb.search({ query: 'QUERY', confirmed: true }), error => error.status === 409 && error.code === 'knowledgeIndexIncompatible');
  assert.equal(calls, 0, 'a non-ready generation rejects before any provider call');

  let renamed = kb.saveDocument({ revision: kb.overview().revision, libraryId, name: 'ALPHA改名.md', content: 'BETA 第二版正文。' }, alpha.documentId);
  assert.equal(renamed.documents.find(row => row.id === alpha.documentId).name, 'ALPHA改名.md');
  assert.equal(renamed.index.status, 'needs-rebuild', 'a rename also invalidates the generation');
  renamed = addDocument(kb, libraryId, 'GAMMA新增.md', 'GAMMA 新文档正文。').view;
  assert.equal(renamed.index.status, 'needs-rebuild', 'a newly added document invalidates the generation');
  assert.equal(renamed.documents.filter(row => row.status === 'stale').length >= 2, true);

  kb.fetchImpl = recordingFetch([]);
  kb.startReindex({ revision: renamed.revision, confirmed: true });
  await kb.whenIdle();
  assert.equal(kb.overview().index.status, 'ready');
  const rebuilt = await kb.search({ query: 'QUERY', confirmed: true });
  const alphaItem = rebuilt.items.find(item => item.documentId === alpha.documentId);
  assert.equal(alphaItem.documentVersion, 3);
  assert.equal(alphaItem.text, 'BETA 第二版正文。');
  assert.equal(alphaItem.title, 'ALPHA改名.md');
});

test('retired documents stop being indexed or cited while their bytes remain', async t => {
  const { kb, libraryId } = fixture(t);
  const alpha = addDocument(kb, libraryId, 'ALPHA规则.md', 'ALPHA 运营规则正文。');
  kb.startReindex({ revision: kb.overview().revision, confirmed: true });
  await kb.whenIdle();
  assert.equal((await kb.search({ query: 'QUERY', confirmed: true })).items.length, 1);
  const retired = kb.deleteDocument(alpha.documentId, { revision: kb.overview().revision });
  assert.equal(retired.index.status, 'needs-rebuild', 'retiring changes the live source set');
  let calls = 0;
  kb.fetchImpl = async () => { calls += 1; throw new Error('must not be called'); };
  await assert.rejects(kb.search({ query: 'QUERY', confirmed: true }), error => error.status === 409 && error.code === 'knowledgeIndexIncompatible');
  assert.equal(calls, 0, 'retirement blocks search without a paid query embedding');
  assert.equal(retired.documents[0].status, 'retired');
  assert.throws(() => kb.startReindex({ revision: kb.overview().revision, confirmed: true }), error => error.code === 'knowledgeIndexEmpty');
  assert.equal(kb.document(alpha.documentId).document.content, 'ALPHA 运营规则正文。');
  assert.equal(kb.document(alpha.documentId).document.status, 'retired');
});

test('config, model and dimension changes make the generation unusable until rebuilt', async t => {
  const { kb, libraryId } = fixture(t);
  addDocument(kb, libraryId, 'ALPHA规则.md', 'ALPHA 运营规则正文。');
  kb.startReindex({ revision: kb.overview().revision, confirmed: true });
  await kb.whenIdle();
  const beforeCalls = kb.fetchImpl;
  const view = kb.saveEmbedding({ revision: kb.overview().revision, enabled: true, baseUrl: ENDPOINT, modelId: 'other-embed', dimensions: DIMS });
  assert.equal(view.embedding.modelId, 'other-embed');
  assert.equal(view.embedding.hasKey, true);
  assert.equal(view.index.status, 'needs-rebuild');
  assert.equal(view.documents[0].status, 'stale');
  let fetchCalls = 0;
  kb.fetchImpl = async () => { fetchCalls += 1; throw new Error('must not be called'); };
  await assert.rejects(kb.search({ query: 'QUERY', confirmed: true }), error => error.status === 409 && error.code === 'knowledgeIndexIncompatible');
  assert.equal(fetchCalls, 0, 'an incompatible generation is rejected before any paid call');
  assert.equal(typeof beforeCalls, 'function');

  kb.fetchImpl = recordingFetch([]);
  kb.startReindex({ revision: kb.overview().revision, confirmed: true });
  await kb.whenIdle();
  assert.equal(kb.overview().index.status, 'ready');
  const switched = kb.saveEmbedding({ revision: kb.overview().revision, enabled: false, baseUrl: ENDPOINT, modelId: 'other-embed', dimensions: DIMS });
  assert.equal(switched.index.status, 'unconfigured');
  await assert.rejects(kb.search({ query: 'QUERY', confirmed: true }), error => error.code === 'knowledgeEmbeddingUnconfigured');
});

test('restarted in-flight index state is interrupted and never auto-resumed', async t => {
  const { dir, kb } = fixture(t);
  writeFileSync(join(dir, 'knowledge-index-state.json'), JSON.stringify({
    schemaVersion: 1, status: 'indexing', jobId: 'prior-job', completed: 1, total: 3,
    indexedAt: null, modelId: 'fake-embed', dimensions: DIMS, error: null,
  }), 'utf8');
  const restarted = new KnowledgeBaseStore(dir, { fetch: async () => { throw new Error('must not resume'); } });
  const view = restarted.overview();
  assert.equal(view.index.status, 'interrupted');
  assert.equal(view.index.jobId, 'prior-job');
  assert.equal(view.index.completed, 1);
  assert.equal(view.index.total, 3);
  assert.equal(view.documents.length, 0);
  assert.equal(kb.overview().index.status, 'interrupted');
  let calls = 0;
  restarted.fetchImpl = async () => { calls += 1; throw new Error('a persisted job must never resume or be paid for'); };
  await assert.rejects(restarted.search({ query: 'QUERY', confirmed: true }), error => error.status === 409 && error.code === 'knowledgeIndexMissing');
  assert.equal(calls, 0, 'an interrupted restart never triggers a paid call');

});

test('a dimension change across batches fails the staged job without publishing', async t => {
  const { dir, kb, libraryId } = fixture(t);
  let call = 0;
  kb.fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    call += 1;
    const dims = call === 1 ? 3 : 4;
    return okJson(payloadFor(body.input, dims));
  };
  addDocument(kb, libraryId, '长文.md', 'ALPHA'.repeat(3000));
  kb.startReindex({ revision: kb.overview().revision, confirmed: true });
  await kb.whenIdle();
  const view = kb.overview();
  assert.equal(view.index.status, 'failed');
  assert.equal(view.index.error.code, 'embeddingDimensionMismatch');
  assert.equal(existsSync(join(dir, 'knowledge-index.json')), false, 'no partial generation is published');
  assert.equal(readdirSync(dir).filter(name => name.startsWith('knowledge-index-vectors-')).length, 0, 'no staged vector file is left behind');
  assert.equal(view.documents[0].status, 'pending');
  assert.equal(storedState(dir).status, 'failed');
});

test('close aborts an outstanding job, refuses new search and preserves published bytes', async t => {
  const { dir, kb, libraryId } = fixture(t);
  addDocument(kb, libraryId, 'ALPHA规则.md', 'ALPHA 运营规则正文。');
  kb.startReindex({ revision: kb.overview().revision, confirmed: true });
  await kb.whenIdle();
  const before = readFileSync(join(dir, 'knowledge-index.json'), 'utf8');
  addDocument(kb, libraryId, 'BETA流程.md', 'BETA 流程正文。');
  let aborted = false;
  kb.fetchImpl = async (url, init) => new Promise((resolve, reject) => {
    init.signal.addEventListener('abort', () => { aborted = true; reject(new Error('aborted')); }, { once: true });
  });
  kb.startReindex({ revision: kb.overview().revision, confirmed: true });
  await new Promise(resolve => setImmediate(resolve));
  kb.close();
  await kb.whenIdle();
  assert.equal(aborted, true);
  assert.equal(kb.overview().index.status, 'cancelled');
  assert.equal(readFileSync(join(dir, 'knowledge-index.json'), 'utf8'), before, 'close never rewrites published bytes');
  assert.throws(() => kb.startReindex({ revision: kb.overview().revision, confirmed: true }), error => error.code === 'knowledgeBaseClosed');
  await assert.rejects(kb.search({ query: 'QUERY', confirmed: true }), error => error.status === 503 && error.code === 'knowledgeBaseClosed');
  const reopened = new KnowledgeBaseStore(dir, { fetch: () => { throw new Error('no resume'); } });
  assert.equal(reopened.overview().index.status, 'cancelled', 'restart reports the interrupted job honestly');
});

test('close aborts an outstanding query embedding instead of stranding it', async t => {
  const { kb, libraryId } = fixture(t);
  addDocument(kb, libraryId, 'ALPHA规则.md', 'ALPHA 运营规则正文。');
  kb.startReindex({ revision: kb.overview().revision, confirmed: true });
  await kb.whenIdle();
  let started = false;
  let aborted = false;
  kb.fetchImpl = async (url, init) => {
    started = true;
    return new Promise((resolve, reject) => {
      init.signal.addEventListener('abort', () => { aborted = true; reject(new Error('aborted')); }, { once: true });
    });
  };
  const pending = kb.search({ query: 'QUERY', confirmed: true });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(started, true);
  kb.close();
  await assert.rejects(pending, error => error.code === 'requestAborted');
  assert.equal(aborted, true, 'close aborted the tracked query transport');
});

function makeRes() {
  const res = new EventEmitter();
  res.statusCode = 0;
  res.headersSent = false;
  res.destroyed = false;
  res.writableEnded = false;
  let payload = '';
  res.writeHead = status => { res.statusCode = status; res.headersSent = true; };
  res.write = chunk => { payload += chunk; };
  res.end = chunk => { if (chunk) payload += chunk; res.writableEnded = true; };
  res.payload = () => payload;
  return res;
}
function jsonWriter(target, status, value) {
  target.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  target.end(JSON.stringify(value));
}
async function dispatch(kb, pathname, method = 'GET', input = null) {
  const res = makeRes();
  const limits = [];
  let handled;
  try {
    handled = await knowledgeBaseRoutes({
      pathname,
      method,
      req: {},
      res,
      body: async (_req, max = 1024 * 1024) => { limits.push(max); return input; },
      json: jsonWriter,
      knowledgeBase: kb,
    });
  } catch (caught) {
    const error = publicError(caught);
    jsonWriter(res, error.status, { title: error.code, detail: error.message });
    handled = true;
  }
  return { handled, status: res.statusCode, body: res.payload() ? JSON.parse(res.payload()) : null, limits };
}

const INDEX_KEYS = ['status', 'jobId', 'completed', 'total', 'indexedAt', 'modelId', 'dimensions', 'error'];
function exactShape(value, keys, label) {
  assert.deepEqual(Object.keys(value).sort(), [...keys].sort(), `${label} must expose exactly the contract keys`);
}
function exactIndex(index, label) {
  exactShape(index, INDEX_KEYS, label);
  assert.equal(typeof index.status, 'string');
  assert.equal(index.jobId === null || typeof index.jobId === 'string', true, `${label} jobId`);
  assert.equal(Number.isSafeInteger(index.completed), true, `${label} completed`);
  assert.equal(Number.isSafeInteger(index.total), true, `${label} total`);
  assert.equal(index.indexedAt === null || typeof index.indexedAt === 'string', true, `${label} indexedAt`);
  assert.equal(index.modelId === null || typeof index.modelId === 'string', true, `${label} modelId`);
  assert.equal(index.dimensions === null || Number.isSafeInteger(index.dimensions), true, `${label} dimensions`);
  assert.equal(index.error === null || (typeof index.error.code === 'string' && typeof index.error.message === 'string'), true, `${label} error`);
}
function exactView(view, label) {
  exactShape(view, ['revision', 'libraries', 'documents', 'embedding', 'index', 'supportedExtensions', 'limits'], label);
  exactShape(view.embedding, ['enabled', 'baseUrl', 'modelId', 'dimensions', 'hasKey', 'configured'], `${label} embedding`);
  exactShape(view.limits, ['maxDocuments', 'maxDocumentCharacters', 'maxTotalCharacters'], `${label} limits`);
  for (const library of view.libraries) exactShape(library, ['id', 'name', 'description', 'enabled', 'createdAt', 'updatedAt'], `${label} library`);
  for (const document of view.documents) {
    exactShape(document, ['id', 'libraryId', 'version', 'name', 'characters', 'sha256', 'createdAt', 'updatedAt', 'status', 'chunkCount'], `${label} document`);
  }
  exactIndex(view.index, `${label} index`);
}

test('first reindex, first cancellation and first failure expose the complete index shape', async t => {
  const { dir, kb, libraryId } = fixture(t);
  exactView(kb.overview(), 'unconfigured overview');
  addDocument(kb, libraryId, 'ALPHA规则.md', 'ALPHA 运营规则正文。');
  const idle = kb.overview();
  exactView(idle, 'needs-rebuild overview');
  assert.equal(idle.index.status, 'needs-rebuild');
  assert.deepEqual([idle.index.indexedAt, idle.index.modelId, idle.index.dimensions, idle.index.jobId, idle.index.error], [null, null, null, null, null]);

  const emptyDir = temp(t);
  const emptyStore = new KnowledgeBaseStore(emptyDir);
  const emptyView = emptyStore.saveEmbedding({ revision: 0, enabled: true, baseUrl: ENDPOINT, modelId: 'fake-embed', dimensions: DIMS, apiKey: KEY });
  exactView(emptyView, 'configured-but-no-index overview');
  assert.equal(emptyView.index.status, 'needs-rebuild');
  assert.deepEqual(emptyView.limits, { maxDocuments: 200, maxDocumentCharacters: 120000, maxTotalCharacters: 2000000 });

  let hold;
  const gate = new Promise(resolve => { hold = resolve; });
  kb.fetchImpl = async (url, init) => { await gate; return okJson(payloadFor(JSON.parse(init.body).input)); };
  const started = kb.startReindex({ revision: idle.revision, confirmed: true });
  exactView(started, 'first indexing overview');
  assert.equal(started.index.status, 'indexing');
  assert.equal(started.index.total, 1);
  assert.equal(started.index.completed, 0);
  assert.deepEqual([started.index.indexedAt, started.index.modelId, started.index.dimensions], [null, null, null], 'nothing is published yet');
  hold();
  await kb.whenIdle();

  addDocument(kb, libraryId, 'BETA流程.md', 'BETA 流程正文。');
  kb.fetchImpl = async () => new Response('SECRET_UPSTREAM_BODY', { status: 500 });
  const failing = kb.startReindex({ revision: kb.overview().revision, confirmed: true });
  exactView(failing, 'indexing overview with a prior generation');
  await kb.whenIdle();
  const failed = kb.overview();
  exactView(failed, 'failed overview');
  assert.equal(failed.index.status, 'failed');
  assert.equal(failed.index.completed, 0);
  assert.equal(failed.index.total, 2);
  assert.equal(/SECRET/.test(failed.index.error.message), false);
  assert.equal(existsSync(join(dir, 'knowledge-index.json')), true);
  kb.close();

  const noIndexDir = temp(t);
  const noIndex = new KnowledgeBaseStore(noIndexDir);
  const noIndexLibrary = noIndex.saveLibrary({ revision: 0, name: '首次失败', description: '', enabled: true });
  noIndex.saveEmbedding({ revision: noIndexLibrary.revision, enabled: true, baseUrl: ENDPOINT, modelId: 'fake-embed', dimensions: DIMS, apiKey: KEY });
  noIndex.saveDocument({ revision: noIndex.overview().revision, libraryId: noIndexLibrary.libraries[0].id, name: 'ALPHA.md', content: 'ALPHA 首次失败正文。' });
  noIndex.fetchImpl = async () => new Response('bad', { status: 500 });
  noIndex.startReindex({ revision: noIndex.overview().revision, confirmed: true });
  await noIndex.whenIdle();
  const failedFirst = noIndex.overview();
  exactView(failedFirst, 'first-failure overview');
  assert.equal(failedFirst.index.status, 'failed');
  assert.deepEqual([failedFirst.index.indexedAt, failedFirst.index.modelId, failedFirst.index.dimensions], [null, null, null], 'a first failure publishes nothing');
  assert.equal(failedFirst.documents[0].status, 'pending');
  assert.equal(existsSync(join(noIndexDir, 'knowledge-index.json')), false);

  noIndex.fetchImpl = (url, init) => new Promise((resolve, reject) => {
    init.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
  });
  noIndex.startReindex({ revision: noIndex.overview().revision, confirmed: true });
  await new Promise(resolve => setImmediate(resolve));
  const cancelledFirst = noIndex.cancelReindex();
  exactView(cancelledFirst, 'first-cancellation overview');
  assert.equal(cancelledFirst.index.status, 'cancelled');
  assert.deepEqual([cancelledFirst.index.indexedAt, cancelledFirst.index.modelId, cancelledFirst.index.dimensions], [null, null, null]);
  noIndex.close();
  await noIndex.whenIdle();
});

test('a document mutation during the query embedding withholds all snippets', async t => {
  const { dir, kb, libraryId } = fixture(t);
  const alpha = addDocument(kb, libraryId, 'ALPHA规则.md', 'ALPHA 运营规则正文。');
  addDocument(kb, libraryId, 'BETA流程.md', 'BETA 流程正文。');
  kb.startReindex({ revision: kb.overview().revision, confirmed: true });
  await kb.whenIdle();
  const before = readFileSync(join(dir, 'knowledge-index.json'), 'utf8');
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let calls = 0;
  kb.fetchImpl = async (url, init) => {
    calls += 1;
    const body = JSON.parse(init.body);
    await gate;
    return okJson(payloadFor(body.input));
  };
  const pending = kb.search({ query: 'QUERY', confirmed: true });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls, 1);
  // The document changes while the query embedding is in flight: the re-check after
  // the await must refuse to release any snippet from the now-stale generation.
  kb.saveDocument({ revision: kb.overview().revision, libraryId, name: 'ALPHA规则.md', content: 'ALPHA 第三版正文。' }, alpha.documentId);
  release();
  const failure = await pending.then(
    () => { throw new Error('a stale generation must not release snippets'); },
    error => error,
  );
  assert.equal(failure.status, 409);
  assert.equal(failure.code, 'knowledgeIndexIncompatible');
  assert.equal(calls, 1, 'exactly one query embedding was made');
  // This error is raised by the post-await re-check, i.e. after that paid query
  // embedding completed, so it must not claim that no paid request was made.
  assert.equal(/未发起付费请求|未检索/.test(failure.message), false, 'the post-await error never claims a paid call was avoided');
  assert.match(failure.message, /已完成/, 'the post-await error states that the query vector request already happened');
  assert.equal(kb.overview().index.status, 'needs-rebuild');
  assert.equal(readFileSync(join(dir, 'knowledge-index.json'), 'utf8'), before, 'the stale generation bytes are preserved for recovery');
  kb.close();
});

test('routes return boolean handling, exact statuses and inherited error shapes', async t => {
  const { kb, libraryId } = fixture(t);
  const base = '/api/agent/knowledge-base';
  assert.equal((await dispatch(kb, '/api/agent/sessions')).handled, false);
  assert.equal((await dispatch(kb, `${base}/unknown`)).handled, false);
  assert.equal((await dispatch(kb, base, 'PATCH')).handled, false);
  assert.equal((await dispatch(kb, base, 'GET')).handled, true);

  const created = await dispatch(kb, `${base}/libraries`, 'POST', { revision: kb.overview().revision, name: '第二库', description: '', enabled: true });
  assert.equal(created.status, 201);
  assert.equal(created.body.libraries.length, 2);
  const secondId = created.body.libraries[1].id;
  const renamed = await dispatch(kb, `${base}/libraries/${secondId}`, 'PUT', { revision: created.body.revision, name: '第二库改名', description: 'x', enabled: false });
  assert.equal(renamed.status, 200);
  assert.equal(renamed.body.libraries[1].name, '第二库改名');
  const stale = await dispatch(kb, `${base}/libraries/${secondId}`, 'PUT', { revision: 1, name: '过期', description: '', enabled: false });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.title, 'knowledgeBaseConflict');

  const document = await dispatch(kb, `${base}/documents`, 'POST', { revision: renamed.body.revision, libraryId, name: 'ALPHA规则.md', content: 'ALPHA 运营规则正文。' });
  assert.equal(document.status, 201);
  assert.equal(document.limits[0], 3 * 1024 * 1024, 'document bodies use the 3 MiB limit');
  const documentId = document.body.documents[0].id;
  const fetched = await dispatch(kb, `${base}/documents/${documentId}`, 'GET');
  assert.equal(fetched.status, 200);
  assert.equal(fetched.body.document.content, 'ALPHA 运营规则正文。');
  const updated = await dispatch(kb, `${base}/documents/${documentId}`, 'PUT', { revision: document.body.revision, libraryId, name: 'ALPHA规则.md', content: 'ALPHA 第二版。' });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.documents[0].version, 2);

  const embedding = await dispatch(kb, `${base}/embedding`, 'PUT', { revision: updated.body.revision, enabled: true, baseUrl: ENDPOINT, modelId: 'fake-embed', dimensions: DIMS, apiKey: KEY });
  assert.equal(embedding.status, 200);
  assert.equal(embedding.body.embedding.hasKey, true);
  assert.equal(JSON.stringify(embedding.body).includes(KEY), false);

  const refusedDelete = await dispatch(kb, `${base}/libraries/${secondId}`, 'DELETE', { revision: embedding.body.revision });
  assert.equal(refusedDelete.status, 200, 'the empty second library may be deleted');
  const blocked = await dispatch(kb, `${base}/libraries/${libraryId}`, 'DELETE', { revision: refusedDelete.body.revision });
  assert.equal(blocked.status, 409);
  assert.equal(blocked.body.title, 'knowledgeLibraryNotEmpty');

  let releaseReindex;
  const reindexGate = new Promise(resolve => { releaseReindex = resolve; });
  kb.fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    await reindexGate;
    return okJson(payloadFor(body.input));
  };
  const started = await dispatch(kb, `${base}/reindex`, 'POST', { revision: refusedDelete.body.revision, confirmed: true });
  assert.equal(started.status, 202);
  assert.equal(started.body.index.status, 'indexing');
  const duplicate = await dispatch(kb, `${base}/reindex`, 'POST', { revision: refusedDelete.body.revision, confirmed: true });
  assert.equal(duplicate.status, 409);
  releaseReindex();
  assert.equal(duplicate.body.title, 'knowledgeBaseBusy');
  await kb.whenIdle();
  const polled = await dispatch(kb, base, 'GET');
  assert.equal(polled.status, 200);
  assert.equal(polled.body.index.status, 'ready');

  const search = await dispatch(kb, `${base}/search`, 'POST', { query: 'QUERY', limit: 2, confirmed: true });
  assert.equal(search.status, 200);
  assert.equal(search.body.semantic, true);
  assert.equal(search.body.items.length, 1);
  assert.equal(search.body.items[0].documentVersion, 2);
  const unconfirmed = await dispatch(kb, `${base}/search`, 'POST', { query: 'QUERY' });
  assert.equal(unconfirmed.status, 400);
  assert.equal(unconfirmed.body.title, 'invalidInput');

  let releaseSecond;
  const secondGate = new Promise(resolve => { releaseSecond = resolve; });
  kb.fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    await secondGate;
    return okJson(payloadFor(body.input));
  };
  const reindexAgain = await dispatch(kb, `${base}/reindex`, 'POST', { revision: polled.body.revision, confirmed: true });
  assert.equal(reindexAgain.status, 202);
  assert.equal(reindexAgain.body.index.status, 'indexing');
  const cancelled = await dispatch(kb, `${base}/reindex/cancel`, 'POST', {});
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.body.index.status, 'cancelled');
  releaseSecond();
  await kb.whenIdle();
  assert.equal((await dispatch(kb, base, 'GET')).body.index.status, 'cancelled');
  const retired = await dispatch(kb, `${base}/documents/${documentId}`, 'DELETE', { revision: cancelled.body.revision });
  assert.equal(retired.status, 200);
  assert.equal(retired.body.documents[0].status, 'retired');
  const missing = await dispatch(kb, `${base}/documents/00000000-0000-4000-8000-000000000000`, 'GET');
  assert.equal(missing.status, 404);
  assert.equal(missing.body.title, 'knowledgeDocumentNotFound');
});

test('a route aborts the in-flight query embedding when the response closes early', async t => {
  const { kb, libraryId } = fixture(t);
  addDocument(kb, libraryId, 'ALPHA规则.md', 'ALPHA 运营规则正文。');
  kb.startReindex({ revision: kb.overview().revision, confirmed: true });
  await kb.whenIdle();
  let aborted = false;
  kb.fetchImpl = async (url, init) => new Promise((resolve, reject) => {
    init.signal.addEventListener('abort', () => { aborted = true; reject(new Error('aborted')); }, { once: true });
  });
  const res = makeRes();
  const pending = knowledgeBaseRoutes({
    pathname: '/api/agent/knowledge-base/search',
    method: 'POST',
    req: {},
    res,
    body: async () => ({ query: 'QUERY', confirmed: true }),
    json: jsonWriter,
    knowledgeBase: kb,
  });
  await new Promise(resolve => setImmediate(resolve));
  res.emit('close');
  await assert.rejects(pending, error => error instanceof AgentError && error.code === 'requestAborted');
  assert.equal(aborted, true);
});
