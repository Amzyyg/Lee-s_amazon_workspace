// Synthetic Workspace Next wire samples for the offline unit tests only (never imported by production code).
// Shapes follow docs/agent/WORKSPACE-NEXT-CONTRACT.md §2 / §4 / §6; every value is invented test data.

export const SAMPLE_WORKSPACE_PATH = '/api/agent/workspace'

export function workspaceViewSample(overrides: { skillsEnabled?: boolean; knowledgeEnabled?: boolean; revision?: number } = {}): Record<string, unknown> {
  return {
    preferences: { revision: overrides.revision ?? 1, skillsEnabled: overrides.skillsEnabled ?? true, knowledgeEnabled: overrides.knowledgeEnabled ?? false },
    counts: {
      conversations: 3,
      packageSkills: { enabled: 2, total: 3 }, textSkills: { enabled: 1, total: 2 },
      knowledgeLibraries: { enabled: 1, total: 2 }, productCards: { enabled: 4, total: 4 },
      memories: { enabled: 1, total: 1 }, roles: { enabled: 1, total: 2 },
      mcp: { configured: 1, total: 2, runtimeEnabled: false },
      models: { enabled: 2, total: 3 },
    },
    metrics: {
      month: '2026-11', timeZone: 'Asia/Shanghai', coverage: 'recorded', firstRecordedAt: '2026-11-02T01:00:00.000Z',
      calls: 5, completed: 3, failed: 1, timeout: 0, cancelled: 1, interrupted: 0, successRate: 0.75,
      skills: [{ kind: 'package', id: 'pkg-sales', title: 'SYN sales', calls: 5, completed: 3, failed: 1, timeout: 0, cancelled: 1, interrupted: 0 }],
    },
  }
}

export function executionSample(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    runId: 'run-1', startedAt: '2026-11-12T02:00:00.000Z', endedAt: '2026-11-12T02:00:04.200Z', elapsedMs: 4200, status: 'completed',
    model: { channelId: 'c1', modelId: 'm1', thinkingLevel: 'auto' },
    tools: [{ callId: 'call-1', name: 'clock', status: 'completed', startedAt: '2026-11-12T02:00:01.000Z', endedAt: '2026-11-12T02:00:01.120Z', elapsedMs: 120, error: null }],
    skills: [{ id: 'pkg-sales', version: 2, title: 'SYN sales', kind: 'package', producer: 'main' }],
    knowledgeSources: [{ id: 'src-1', documentId: 'doc-1', documentVersion: 1, libraryId: 'lib-1', title: 'SYN guide.md', chunkIndex: 0, text: 'SYN snippet', score: 0.83 }],
    ...overrides,
  }
}

export function knowledgeBaseSample(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    revision: 4,
    libraries: [{ id: 'lib-1', name: 'SYN library', description: 'synthetic', enabled: true, createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z' }],
    documents: [{ id: 'doc-1', libraryId: 'lib-1', version: 1, name: 'guide.md', characters: 1200, sha256: 'a'.repeat(64), createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z', status: 'ready', chunkCount: 2 }],
    embedding: { enabled: true, baseUrl: 'https://embed.invalid/v1', modelId: 'syn-embed', dimensions: null, hasKey: true, configured: true },
    index: { status: 'ready', jobId: null, completed: 2, total: 2, indexedAt: '2026-11-01T01:00:00.000Z', modelId: 'syn-embed', dimensions: 8, error: null },
    supportedExtensions: ['.md', '.txt', '.csv', '.json', '.mmd'],
    limits: { maxDocuments: 200, maxDocumentCharacters: 120000, maxTotalCharacters: 2000000 },
    ...overrides,
  }
}
