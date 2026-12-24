// Standalone Agent workspace helpers (pure, no DOM, no network). The Agent screens bypass the ERP shell; these helpers keep
// "return to workbench" coherent with the browser history instead of stacking duplicate entries.

/** Route names rendered without the ERP shell. Keep in sync with `meta.standalone` in the router. */
export const AGENT_ROUTE_NAMES = ['business-agent', 'category-research', 'product-research', 'voc-analysis'] as const

export const WORKBENCH_PATH = '/'

/** True for `/agent` and everything below it (query/hash tolerated). Anything that is not a string is not an Agent path. */
export function isAgentPath(path: unknown): boolean {
  if (typeof path !== 'string') return false
  return /^\/agent(?:[/?#]|$)/.test(path)
}

/** A same-origin in-app path usable as a history target (rejects protocol-relative and absolute URLs). */
function isInAppPath(path: unknown): path is string {
  return typeof path === 'string' && path.startsWith('/') && !path.startsWith('//')
}

export type ReturnPlan = { kind: 'back' } | { kind: 'push' }

/**
 * Leaving to the workbench: when the entry before this screen is an ERP page, step back to it (so browser-back / forward
 * stay a straight line); otherwise (direct open, reload, or came from another Agent screen) push the workbench home.
 */
export function planWorkbenchReturn(previous: unknown): ReturnPlan {
  return isInAppPath(previous) && !isAgentPath(previous) ? { kind: 'back' } : { kind: 'push' }
}
