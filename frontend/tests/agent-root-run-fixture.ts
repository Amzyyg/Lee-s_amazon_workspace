// Synthetic root-run transport receipts for mounted tests only; no production import or real network.
export function rootRunSample(sessionId = 's1', requestKey = 'fixture-request', id = 'fixture-run') {
  return { id, sessionId, taskId: null, requestKey, requestHash: 'synthetic-hash', status: 'completed', inputRefs: { userMessageId: 'fixture-u', assistantMessageId: 'fixture-a', imageIds: [] }, effectiveContext: { dataAccess: 'none', businessScope: null, taskRef: null, skillRefs: [], roleRef: null, selection: { channelId: 'c1', modelId: 'm1', thinkingLevel: 'auto' }, limits: { maxBusinessReads: 60, maxModelSteps: 32, timeoutSeconds: 600 } }, lastSequence: 0, startedAt: '2026-11-14T00:00:00Z', endedAt: '2026-11-14T00:00:01Z', error: null }
}
export function rootRunEvents(run: Omit<ReturnType<typeof rootRunSample>, 'endedAt'> & { endedAt: string | null }, frames: Record<string, unknown>[] = []) {
  const items = frames.map((payload, index) => ({ runId: run.id, sequence: index + 1, recordedAt: run.startedAt, type: payload.type, producer: 'main', payload }))
  return { run: { ...run, lastSequence: items.length }, items, next: items.length, hasMore: false }
}
