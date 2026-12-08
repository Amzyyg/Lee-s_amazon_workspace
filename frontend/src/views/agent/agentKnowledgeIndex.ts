// Honest document-index readiness for the Knowledge "检索管理" section (pure, unit-testable). Reasons derive only from the host
// view; nothing is guessed. Embedding configuration itself is edited only in Model Settings.
import type { KnowledgeBaseView } from '../../types/agentWorkspace'

const liveDocuments = (view: KnowledgeBaseView): number => view.documents.filter((doc) => doc.status !== 'retired').length

/** Why document search is unavailable right now, or null when the index is ready for search. */
export function searchBlockReason(view: KnowledgeBaseView | null): string | null {
  if (!view) return '知识库状态未加载。'
  if (!view.embedding.configured) return '未配置独立 Embedding：请到「模型设置 › 向量模型」配置后重建索引。'
  if (!view.embedding.enabled) return 'Embedding 未启用：请到「模型设置 › 向量模型」启用。'
  switch (view.index.status) {
    case 'ready': return null
    case 'unconfigured': return '索引尚未建立：请先重建索引。'
    case 'needs-rebuild': return '配置或文档已变化：需要重建兼容索引后才能检索。'
    case 'indexing': return '索引正在重建，完成后才能检索。'
    case 'failed': return `上次重建失败${view.index.error ? `：${view.index.error.message}` : ''}。`
    case 'cancelled': return '上次重建已取消，索引不可用。'
    case 'interrupted': return '上次重建被中断，索引不可用。'
  }
}

/** Why "重建索引" is disabled, or null when it can be started (the start itself still needs an explicit cost confirmation). */
export function reindexBlockReason(view: KnowledgeBaseView | null, indexing: boolean): string | null {
  if (!view) return '知识库状态未加载。'
  if (indexing || view.index.status === 'indexing') return '正在重建索引。'
  if (!view.embedding.configured) return '未配置独立 Embedding（在模型设置中配置）。'
  if (!view.embedding.enabled) return 'Embedding 未启用（在模型设置中启用）。'
  if (liveDocuments(view) === 0) return '没有可索引的有效文档。'
  return null
}
