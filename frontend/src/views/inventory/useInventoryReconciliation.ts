// Batched visible-page reconciliation composable for Domestic & FBA inventory tables.
// Deduplicates exact keys, chunks >100 keys, aborts and clears on scope/key change or unmount, and avoids reactive loops.
import { computed, getCurrentScope, onScopeDispose, ref, shallowRef, watch, type Ref } from 'vue'
import { LOGIN_REQUIRED, toApiError, type ApiError } from '../../api/http'
import {
  fetchReconciliationPage,
  isValidReconciliationKey,
  MAX_RECONCILIATION_PAGE_KEYS,
  type ReconciliationGroup,
  type ReconciliationKey,
  type ReconciliationKind,
  type ReconciliationResponse,
  type ReconciliationRow,
} from '../../api/inventoryReconciliation'

const MAX_CONCURRENT_CHUNKS = 2
const EMPTY_ROWS: ReadonlyMap<string, ReconciliationRow> = new Map()

export interface InventoryReconciliationState {
  find: (key: ReconciliationKey) => ReconciliationRow | undefined
  loading: Ref<boolean>
  error: Ref<string | null>
  retry: () => void
}

interface BatchTarget {
  group: ReconciliationGroup
  keys: ReconciliationKey[]
  signature: string
}

function encodeKey(key: ReconciliationKey): string {
  return `${key.sourceAccount}\u001f${key.warehouseId === null ? '\0' : key.warehouseId}\u001f${key.sku}`
}

function buildBatchTarget(
  kind: ReconciliationKind,
  group: ReconciliationGroup,
  rawKeys: readonly ReconciliationKey[],
): BatchTarget {
  const seen = new Set<string>()
  const deduped: ReconciliationKey[] = []
  const parts: string[] = []
  for (const item of rawKeys) {
    if (!item || !isValidReconciliationKey(kind, group, item)) continue
    const normalized: ReconciliationKey = {
      sourceAccount: item.sourceAccount,
      warehouseId: group === 'sku' ? null : item.warehouseId,
      sku: item.sku,
    }
    const token = encodeKey(normalized)
    if (seen.has(token)) continue
    seen.add(token)
    deduped.push(normalized)
    parts.push(token)
  }
  return {
    group,
    keys: deduped,
    signature: `${kind}\0${group}\n${parts.join('\n')}`,
  }
}

function describeError(err: ApiError): string {
  if (err.status === 401 || err.code === LOGIN_REQUIRED) return '登录会话已失效，请重新登录。'
  if (err.kind === 'unavailable' || err.status === 503) return '库存对账暂不可用，请稍后重试。'
  if (err.kind === 'timeout') return '库存对账读取超时，请稍后重试。'
  if (err.kind === 'network') return '网络连接异常，未能读取库存对账。'
  if (err.kind === 'invalid') return '库存对账返回结构校验未通过。'
  if (err.status === 400) return '库存对账查询参数不合法。'
  return '库存对账读取失败，请稍后重试。'
}

export function useInventoryReconciliation(
  kind: ReconciliationKind,
  groupBy: () => ReconciliationGroup,
  keys: () => readonly ReconciliationKey[],
): InventoryReconciliationState {
  const rowsByKey = shallowRef<ReadonlyMap<string, ReconciliationRow>>(EMPTY_ROWS)
  const settledSignature = ref('')
  const loading = ref(false)
  const error = ref<string | null>(null)
  const target = computed<BatchTarget>(() => buildBatchTarget(kind, groupBy(), keys()))

  let controller: AbortController | null = null
  let sequence = 0
  let disposed = false

  function abortInFlight(): void {
    if (controller) {
      controller.abort()
      controller = null
    }
  }

  async function execute(next: BatchTarget): Promise<void> {
    if (disposed) return
    abortInFlight()
    const ticket = ++sequence
    rowsByKey.value = EMPTY_ROWS
    settledSignature.value = ''
    error.value = null

    if (next.keys.length === 0) {
      loading.value = false
      settledSignature.value = next.signature
      return
    }

    const current = new AbortController()
    controller = current
    loading.value = true

    const chunks: ReconciliationKey[][] = []
    for (let i = 0; i < next.keys.length; i += MAX_RECONCILIATION_PAGE_KEYS) {
      chunks.push(next.keys.slice(i, i + MAX_RECONCILIATION_PAGE_KEYS))
    }

    try {
      const responses = new Array<ReconciliationResponse>(chunks.length)
      let cursor = 0
      const workerCount = Math.min(MAX_CONCURRENT_CHUNKS, chunks.length)
      const workers = Array.from({ length: workerCount }, async () => {
        while (!current.signal.aborted) {
          const idx = cursor++
          if (idx >= chunks.length) return
          responses[idx] = await fetchReconciliationPage(
            { kind, groupBy: next.group, keys: chunks[idx]! },
            current.signal,
          )
        }
      })
      await Promise.all(workers)
      if (ticket !== sequence || current.signal.aborted) return

      const merged = new Map<string, ReconciliationRow>()
      for (const res of responses) {
        for (const row of res.rows) merged.set(encodeKey(row), row)
      }
      rowsByKey.value = merged
      settledSignature.value = next.signature
      loading.value = false
    } catch (caught) {
      current.abort()
      if (ticket !== sequence) return
      const apiErr = toApiError(caught)
      if (apiErr.kind === 'aborted') {
        loading.value = false
        return
      }
      rowsByKey.value = EMPTY_ROWS
      settledSignature.value = ''
      error.value = describeError(apiErr)
      loading.value = false
    } finally {
      if (ticket === sequence && controller === current) controller = null
    }
  }

  const stopWatch = watch(
    () => target.value.signature,
    () => {
      void execute(target.value)
    },
    { immediate: true },
  )

  function find(key: ReconciliationKey): ReconciliationRow | undefined {
    const current = target.value
    if (settledSignature.value !== current.signature) return undefined
    if (!key || !isValidReconciliationKey(kind, current.group, key)) return undefined
    return rowsByKey.value.get(encodeKey(key))
  }

  function retry(): void {
    if (!disposed) void execute(target.value)
  }

  function dispose(): void {
    disposed = true
    stopWatch()
    sequence += 1
    abortInFlight()
    loading.value = false
  }

  if (getCurrentScope()) onScopeDispose(dispose)

  return { find, loading, error, retry }
}
