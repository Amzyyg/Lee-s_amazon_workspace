import { randomUUID } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { markInterrupted, readSessionFile, writeSessionFile } from '../session-files.mjs';

export function createSessions(directory) {
  const root = resolve(directory);
  const pathFor = id => join(root, 'session-' + id + '.json');

  function get(id) {
    return readSessionFile(pathFor(id));
  }

  function save(current, change, events = 1) {
    const session = {
      ...current, ...change, report: null, cursor: current.cursor + events, updatedAt: new Date().toISOString(),
    };
    writeSessionFile(pathFor(session.id), session);
    return session;
  }

  function all() {
    if (!existsSync(root)) return [];
    return readdirSync(root).filter(file => /^session-[a-z0-9][a-z0-9_-]{0,63}\.json$/.test(file))
      .map(file => get(file.slice(8, -5)));
  }

  for (const session of all()) {
    markInterrupted(session, current => current.state === 'running', current => save(current, { state: 'interrupted' }));
  }

  function list() {
    return all().map(({ id, state, request, scope, updatedAt }) => ({
      id, state, request, title: scope?.title || request.input, updatedAt,
    })).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
  }

  function prepare(current, request, { scope, variants, coverage, textStatus }) {
    const state = !scope && variants.length > 1 ? 'clarifying'
      : scope && textStatus.new + textStatus.complete > 0 ? 'draft' : 'blocked';
    return save(current ?? { id: randomUUID(), revision: 0, cursor: 0 }, {
      state, revision: (current?.revision ?? 0) + 1, confirmedRevision: null, runId: null, runSettings: null,
      request, scope, variants, coverage, textStatus, progress: null, advice: {}, error: null,
    });
  }

  function confirm(current, runSettings) {
    return save(current, {
      state: 'running', confirmedRevision: current.revision, runId: randomUUID(), runSettings, error: null,
      progress: { total: current.textStatus.new, done: 0, failed: 0 },
    });
  }

  return { get, list, prepare, confirm, save };
}
