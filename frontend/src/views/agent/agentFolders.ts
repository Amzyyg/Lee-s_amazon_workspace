// Conversation folders: pure helpers of the history rail (flat grouping, metadata only - a folder never carries model, scope or content).
import type { ConversationSummary, Folder } from '../../types/agent'
import { groupSessionsByRecency, type SessionGroupKey } from './agentChatPresentation'

export const FOLDER_NAME_MAX = 60
export const SESSION_TITLE_MAX = 120
export const FILTER_ALL = 'all'
export const FILTER_UNFILED = 'unfiled'

export type NameIssue = 'empty' | 'long' | null
export function nameIssue(name: string, max: number): NameIssue {
  const trimmed = name.trim()
  return trimmed === '' ? 'empty' : trimmed.length > max ? 'long' : null
}

export interface RailSection {
  key: string
  kind: 'folder' | 'recency'
  folder: Folder | null
  recency: SessionGroupKey | null
  items: ConversationSummary[]
}

const time = (item: { updatedAt: string }): number => {
  const value = new Date(item.updatedAt).getTime()
  return Number.isNaN(value) ? Number.NEGATIVE_INFINITY : value
}

/**
 * Folder sections first (every folder is listed even when empty, so a new chat can be started in it), then the recency groups of the UNFILED
 * conversations. A conversation whose folder is not (or no longer) known is shown as unfiled - never hidden. `filter` narrows the rail.
 */
export function buildRail(sessions: readonly ConversationSummary[], folders: readonly Folder[], filter: string, now: Date): RailSection[] {
  const known = new Set(folders.map((folder) => folder.id))
  const sections: RailSection[] = []
  if (filter === FILTER_ALL || (filter !== FILTER_UNFILED && known.has(filter))) {
    for (const folder of folders) {
      if (filter !== FILTER_ALL && filter !== folder.id) continue
      const items = sessions.filter((item) => item.folderId === folder.id).sort((a, b) => time(b) - time(a))
      sections.push({ key: `folder:${folder.id}`, kind: 'folder', folder, recency: null, items })
    }
  }
  if (filter === FILTER_ALL || filter === FILTER_UNFILED || !known.has(filter)) {
    const unfiled = sessions.filter((item) => !item.folderId || !known.has(item.folderId))
    for (const group of groupSessionsByRecency(unfiled, now)) sections.push({ key: `recency:${group.key}`, kind: 'recency', folder: null, recency: group.key, items: group.items })
  }
  return sections
}
