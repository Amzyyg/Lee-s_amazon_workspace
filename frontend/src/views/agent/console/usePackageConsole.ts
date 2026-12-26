import { computed, onBeforeUnmount, ref, shallowRef } from 'vue'
import { buildUrl, noteFirstPageRequestDispatched } from '../../../api/http'
import { reportUnauthorized } from '../../../auth/authEvents'
import {
  isTerminalPackageRunState,
  PACKAGES_API_BASE,
  type DatasetRef,
  type PackageApiResult,
  type PackageBlockSpec,
  type PackageBlockType,
  type PackageDataSource,
  type PackageDisablePayload,
  type PackageDraftPayload,
  type PackageEnablePayload,
  type PackageInputField,
  type PackageInputsMap,
  type PackageInputType,
  type PackageManagementMode,
  type PackageManifest,
  type PackageParamValue,
  type PackageRecord,
  type PackageReport,
  type PackageResultBlock,
  type PackageRollbackPayload,
  type PackageRun,
  type PackageRunMode,
  type PackageRunsList,
  type PackageRunState,
  type PackageRunStep,
  type PackageRunSummary,
  type PackageScalar,
  type PackagesSnapshot,
  type PackageSourcesSnapshot,
  type PackageStartRunPayload,
  type PackageStepSpec,
  type PackageStepState,
  type PackageTrialPayload,
  type PackageValidateResult,
  type PackageVersion,
  type ReportCell,
  type SourceAvailability,
  type SourceFieldSpec,
} from './packageTypes'

const POLL_INTERVAL_MS = 1800

function asObj(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
}

function asStr(v: unknown): string | null {
  return typeof v === 'string' ? v : null
}

function asStrArr(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((item): item is string => typeof item === 'string') : []
}

function asScalar(v: unknown): PackageScalar | null {
  if (typeof v === 'string' || typeof v === 'boolean') return v
  if (typeof v === 'number' && Number.isFinite(v)) return v
  return null
}

function parseInputType(v: unknown): PackageInputType | null {
  return v === 'string' || v === 'enum' || v === 'integer' || v === 'boolean' || v === 'date' ? v : null
}

function parseBlockType(v: unknown): PackageBlockType | null {
  return v === 'metric' || v === 'table' || v === 'line' || v === 'bar' ? v : null
}

function parseManagementMode(v: unknown): PackageManagementMode {
  return v === 'login' ? 'login' : 'unavailable'
}

function parseAvailability(v: unknown): SourceAvailability {
  return v === 'unknown' || v === 'observed' || v === 'delayed' || v === 'unavailable' ? v : 'unknown'
}

function parseRunMode(v: unknown): PackageRunMode | null {
  return v === 'trial' || v === 'run' ? v : null
}

function parseRunState(v: unknown): PackageRunState | null {
  if (
    v === 'queued' ||
    v === 'running' ||
    v === 'done' ||
    v === 'partial' ||
    v === 'failed' ||
    v === 'stopped' ||
    v === 'interrupted'
  ) {
    return v
  }
  return null
}

function parseStepState(v: unknown): PackageStepState {
  if (v === 'pending' || v === 'running' || v === 'done' || v === 'failed' || v === 'skipped' || v === 'stopped') {
    return v
  }
  return 'pending'
}

function parseDatasetRef(v: unknown): DatasetRef | null {
  const o = asObj(v)
  if (!o || typeof o.id !== 'string' || typeof o.version !== 'number' || !Number.isSafeInteger(o.version)) {
    return null
  }
  return { id: o.id, version: o.version }
}

function parseInputField(v: unknown): PackageInputField | null {
  const o = asObj(v)
  const type = parseInputType(o?.type)
  if (!o || typeof o.id !== 'string' || typeof o.label !== 'string' || !type) return null
  const field: PackageInputField = { id: o.id, label: o.label, type }
  const def = asScalar(o.default)
  if (def !== null) field.default = def
  if (Array.isArray(o.options)) {
    field.options = o.options.map(asScalar).filter((item): item is PackageScalar => item !== null)
  }
  if (typeof o.min === 'number' && Number.isFinite(o.min)) field.min = o.min
  if (typeof o.max === 'number' && Number.isFinite(o.max)) field.max = o.max
  return field
}

function parseStepSpec(v: unknown): PackageStepSpec | null {
  const o = asObj(v)
  const dataset = parseDatasetRef(o?.dataset)
  const params = asObj(o?.params)
  if (!o || typeof o.id !== 'string' || typeof o.title !== 'string' || !dataset || !params) return null
  const spec: PackageStepSpec = {
    id: o.id,
    title: o.title,
    dataset,
    params: params as Record<string, PackageParamValue>,
    fields: asStrArr(o.fields),
  }
  if (Array.isArray(o.transforms)) {
    spec.transforms = o.transforms.map(asObj).filter((t): t is Record<string, unknown> => t !== null)
  }
  return spec
}

function parseBlockSpec(v: unknown): PackageBlockSpec | null {
  const o = asObj(v)
  const type = parseBlockType(o?.type)
  if (!o || !type || typeof o.title !== 'string' || typeof o.stepId !== 'string') return null
  const block: PackageBlockSpec = {
    type,
    title: o.title,
    stepId: o.stepId,
    fields: asStrArr(o.fields),
  }
  if (Array.isArray(o.labels)) block.labels = asStrArr(o.labels)
  return block
}

function parseManifest(v: unknown): PackageManifest | null {
  const o = asObj(v)
  if (
    !o ||
    o.schemaVersion !== 1 ||
    typeof o.id !== 'string' ||
    typeof o.version !== 'number' ||
    !Number.isSafeInteger(o.version) ||
    o.version <= 0 ||
    typeof o.title !== 'string'
  ) {
    return null
  }
  const inputs = Array.isArray(o.inputs)
    ? o.inputs.map(parseInputField).filter((i): i is PackageInputField => i !== null)
    : []
  const steps = Array.isArray(o.steps)
    ? o.steps.map(parseStepSpec).filter((s): s is PackageStepSpec => s !== null)
    : []
  const blocks = Array.isArray(o.blocks)
    ? o.blocks.map(parseBlockSpec).filter((b): b is PackageBlockSpec => b !== null)
    : []
  const manifest: PackageManifest = {
    schemaVersion: 1,
    id: o.id,
    version: o.version,
    title: o.title,
    inputs,
    steps,
    blocks,
  }
  if (typeof o.description === 'string') manifest.description = o.description
  return manifest
}

function parseVersion(v: unknown): PackageVersion | null {
  const o = asObj(v)
  const manifest = parseManifest(o?.manifest)
  if (!o || !manifest) return null
  return {
    manifest,
    createdAt: asStr(o.createdAt) ?? '',
    trialRunId: asStr(o.trialRunId),
    enabledBefore: Boolean(o.enabledBefore),
    permissions: asStrArr(o.permissions),
    added: asStrArr(o.added),
    removed: asStrArr(o.removed),
    delayed: asStrArr(o.delayed),
  }
}

export function parsePackagesSnapshot(raw: unknown): PackagesSnapshot | null {
  const root = asObj(raw)
  if (!root || !Array.isArray(root.packages)) return null
  const packages: PackageRecord[] = root.packages
    .map((item) => {
      const o = asObj(item)
      if (!o || typeof o.id !== 'string' || typeof o.title !== 'string' || !Array.isArray(o.versions)) {
        return null
      }
      const activeVersion =
        typeof o.activeVersion === 'number' && Number.isSafeInteger(o.activeVersion) ? o.activeVersion : null
      return {
        id: o.id,
        title: o.title,
        activeVersion,
        versions: o.versions.map(parseVersion).filter((ver): ver is PackageVersion => ver !== null),
      }
    })
    .filter((pkg): pkg is PackageRecord => pkg !== null)
  const examples = Array.isArray(root.examples)
    ? root.examples.map(parseManifest).filter((ex): ex is PackageManifest => ex !== null)
    : []
  return {
    revision: typeof root.revision === 'number' && Number.isFinite(root.revision) ? root.revision : 0,
    writable: Boolean(root.writable),
    management: parseManagementMode(root.management),
    packages,
    examples,
  }
}

export function parseValidateResult(raw: unknown): PackageValidateResult | null {
  const root = asObj(raw)
  const version = parseVersion(root?.version)
  if (!root || !version) return null
  return {
    revision: typeof root.revision === 'number' && Number.isFinite(root.revision) ? root.revision : 0,
    version,
  }
}

export function parseSourcesSnapshot(raw: unknown): PackageSourcesSnapshot | null {
  const root = asObj(raw)
  if (!root || !Array.isArray(root.sources)) return null
  const sources: PackageDataSource[] = root.sources
    .map((item) => {
      const o = asObj(item)
      if (!o || typeof o.id !== 'string' || typeof o.version !== 'number' || !Number.isSafeInteger(o.version)) {
        return null
      }
      const fields: SourceFieldSpec[] = Array.isArray(o.fields)
        ? o.fields
            .map((f) => {
              const fo = asObj(f)
              if (!fo || typeof fo.id !== 'string' || typeof fo.meaning !== 'string') return null
              const spec: SourceFieldSpec = { id: fo.id, meaning: fo.meaning, summable: Boolean(fo.summable) }
              if (typeof fo.unit === 'string') spec.unit = fo.unit
              return spec
            })
            .filter((f): f is SourceFieldSpec => f !== null)
        : []
      return {
        id: o.id,
        version: o.version,
        title: asStr(o.title) ?? o.id,
        description: asStr(o.description) ?? '',
        grain: asStr(o.grain) ?? '',
        fields,
        inputSchema: asObj(o.inputSchema),
        notAdditive: asStr(o.notAdditive) ?? '',
        gaps: asStrArr(o.gaps),
        asOf: asStr(o.asOf),
        availability: parseAvailability(o.availability),
      }
    })
    .filter((s): s is PackageDataSource => s !== null)
  return { sources }
}

function parseRunSummary(v: unknown): PackageRunSummary | null {
  const o = asObj(v)
  const mode = parseRunMode(o?.mode)
  const state = parseRunState(o?.state)
  if (
    !o ||
    typeof o.id !== 'string' ||
    typeof o.packageId !== 'string' ||
    typeof o.version !== 'number' ||
    !Number.isSafeInteger(o.version) ||
    !mode ||
    typeof o.title !== 'string' ||
    !state
  ) {
    return null
  }
  return {
    id: o.id,
    packageId: o.packageId,
    version: o.version,
    mode,
    title: o.title,
    state,
    updatedAt: asStr(o.updatedAt) ?? '',
  }
}

function parseRunStep(v: unknown): PackageRunStep | null {
  const o = asObj(v)
  const dataset = parseDatasetRef(o?.dataset)
  if (!o || typeof o.id !== 'string' || typeof o.title !== 'string' || !dataset) return null
  return {
    id: o.id,
    title: o.title,
    dataset,
    state: parseStepState(o.state),
    condition: asStr(o.condition) ?? '',
    rule: asStr(o.rule) ?? '',
    truncated: Boolean(o.truncated),
    asOf: asStr(o.asOf),
    fetchedAt: asStr(o.fetchedAt),
    error: asStr(o.error),
  }
}

function parseCell(v: unknown): ReportCell {
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return v
  if (typeof v === 'number' && Number.isFinite(v)) return v
  return null
}

function parseResultBlock(v: unknown): PackageResultBlock | null {
  const o = asObj(v)
  const type = parseBlockType(o?.type)
  const dataset = parseDatasetRef(o?.dataset)
  if (!o || !type || typeof o.title !== 'string' || typeof o.stepId !== 'string' || !dataset) return null
  const rows: ReportCell[][] = Array.isArray(o.rows)
    ? o.rows.map((row) => (Array.isArray(row) ? row.map(parseCell) : []))
    : []
  const block: PackageResultBlock = {
    type,
    title: o.title,
    stepId: o.stepId,
    dataset,
    asOf: asStr(o.asOf),
    fetchedAt: asStr(o.fetchedAt),
    truncated: Boolean(o.truncated),
    gaps: asStrArr(o.gaps),
    columns: asStrArr(o.columns),
    rows,
  }
  if (Array.isArray(o.partialDays)) {
    block.partialDays = o.partialDays.map((d) =>
      typeof d === 'number' && Number.isFinite(d) ? d : null,
    )
  }
  return block
}

function parseReport(v: unknown): PackageReport | null {
  const o = asObj(v)
  if (!o || typeof o.title !== 'string' || !Array.isArray(o.blocks)) return null
  return {
    title: o.title,
    blocks: o.blocks.map(parseResultBlock).filter((b): b is PackageResultBlock => b !== null),
    limits: asStrArr(o.limits),
  }
}

function parseInputsMap(v: unknown): PackageInputsMap {
  const o = asObj(v)
  if (!o) return {}
  const out: PackageInputsMap = {}
  for (const [k, val] of Object.entries(o)) {
    const scalar = asScalar(val)
    if (scalar !== null) out[k] = scalar
  }
  return out
}

export function parsePackageRun(raw: unknown): PackageRun | null {
  const o = asObj(raw)
  const summary = parseRunSummary(o)
  if (!o || !summary) return null
  return {
    ...summary,
    queuePosition:
      typeof o.queuePosition === 'number' && Number.isFinite(o.queuePosition) ? o.queuePosition : null,
    inputs: parseInputsMap(o.inputs),
    steps: Array.isArray(o.steps)
      ? o.steps.map(parseRunStep).filter((s): s is PackageRunStep => s !== null)
      : [],
    gaps: asStrArr(o.gaps),
    error: asStr(o.error),
    report: parseReport(o.report),
  }
}

export function parseRunsList(raw: unknown): PackageRunsList | null {
  const root = asObj(raw)
  if (!root || !Array.isArray(root.runs)) return null
  return {
    runs: root.runs.map(parseRunSummary).filter((r): r is PackageRunSummary => r !== null),
  }
}

function readServerError(body: unknown): { code: string | null; message: string } {
  const root = asObj(body)
  const errObj = asObj(root?.error) ?? root
  return {
    code: typeof errObj?.code === 'string' ? errObj.code : null,
    message: typeof errObj?.message === 'string' ? errObj.message : '',
  }
}

async function readSafeJson(res: Response): Promise<unknown> {
  try {
    return (await res.json()) as unknown
  } catch {
    return null
  }
}

function describePackageError(
  status: number | null,
  code: string | null,
  message: string,
  fallback: string,
): string {
  if (status === 401 || code === 'loginRequired') return '当前登录已过期或已被撤销，正在返回登录页'
  if (code === 'authUnavailable') return '登录校验服务暂时不可用，请稍后重试'
  if (code === 'originRejected') return '请求来源校验未通过，请通过站点同源地址访问'
  if (status === 409) return message || '功能包状态已更新，已为您刷新最新列表'
  if (status === 503) return message || '功能包服务暂不可用，请稍后重试'
  if (status === null) return '无法连接服务端，请检查网络后重试'
  return message || fallback
}

async function requestJson<T>(
  subpath: string,
  opts: {
    method: 'GET' | 'POST'
    body?: Record<string, unknown>
    signal?: AbortSignal
    fallbackError: string
    parse: (raw: unknown) => T | null
  },
): Promise<PackageApiResult<T>> {
  try {
    const path = `${PACKAGES_API_BASE}${subpath}`
    noteFirstPageRequestDispatched(`/api${path}`)
    const headers: Record<string, string> = { Accept: 'application/json' }
    if (opts.method === 'POST') headers['Content-Type'] = 'application/json'
    const res = await fetch(buildUrl(path), {
      method: opts.method,
      headers,
      body: opts.method === 'POST' ? JSON.stringify(opts.body ?? {}) : undefined,
      signal: opts.signal,
      credentials: 'same-origin',
      cache: 'no-store',
    })
    const raw = await readSafeJson(res)
    if (!res.ok) {
      const parsed = readServerError(raw)
      const expired = reportUnauthorized(res.status, parsed.code ? { code: parsed.code } : raw)
      return {
        ok: false,
        status: res.status,
        code: expired ? 'loginRequired' : parsed.code,
        message: describePackageError(
          res.status,
          expired ? 'loginRequired' : parsed.code,
          parsed.message,
          opts.fallbackError,
        ),
      }
    }
    const parsed = opts.parse(raw)
    if (!parsed) {
      return { ok: false, status: res.status, code: 'serviceError', message: '服务端返回数据格式异常' }
    }
    return { ok: true, ...parsed }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { ok: false, status: null, code: 'aborted', message: '' }
    }
    return {
      ok: false,
      status: null,
      code: null,
      message: describePackageError(null, null, '', opts.fallbackError),
    }
  }
}

export function usePackageConsole() {
  const snapshot = shallowRef<PackagesSnapshot | null>(null)
  const packagesLoading = ref(false)
  const packagesError = ref('')

  const sources = shallowRef<PackageDataSource[]>([])
  const sourcesLoaded = ref(false)
  const sourcesLoading = ref(false)
  const sourcesError = ref('')
  const delayedSourceKeys = computed<string[]>(() =>
    sources.value
      .filter((item) => item.availability === 'delayed')
      .map((item) => `${item.id}@${item.version}`),
  )

  const runs = shallowRef<PackageRunSummary[]>([])
  const runsLoading = ref(false)
  const runsError = ref('')

  const currentRun = shallowRef<PackageRun | null>(null)
  const currentRunLoading = ref(false)
  const currentRunError = ref('')
  const runPolling = ref(false)

  const trialRun = shallowRef<PackageRun | null>(null)
  const trialRunLoading = ref(false)
  const trialRunError = ref('')
  const trialPolling = ref(false)

  const mutating = ref(false)
  const mutationError = ref('')
  const stoppingRun = ref(false)

  const packages = computed<PackageRecord[]>(() => snapshot.value?.packages ?? [])
  const activePackages = computed<PackageRecord[]>(() =>
    packages.value.filter((pkg) => pkg.activeVersion !== null),
  )
  const examples = computed<PackageManifest[]>(() => snapshot.value?.examples ?? [])
  const revision = computed<number>(() => snapshot.value?.revision ?? 0)
  const writable = computed<boolean>(() => snapshot.value?.writable ?? false)
  const management = computed<PackageManagementMode>(
    () => snapshot.value?.management ?? 'unavailable',
  )

  let disposed = false
  let packagesSeq = 0
  let sourcesSeq = 0
  let runsSeq = 0
  let currentRunSeq = 0
  let trialRunSeq = 0

  let packagesController: AbortController | null = null
  let sourcesController: AbortController | null = null
  let runsController: AbortController | null = null
  let currentRunController: AbortController | null = null
  let trialRunController: AbortController | null = null
  let validateController: AbortController | null = null

  let runPollTimer: ReturnType<typeof setTimeout> | null = null
  let trialPollTimer: ReturnType<typeof setTimeout> | null = null

  function stopRunPolling(): void {
    if (runPollTimer !== null) {
      clearTimeout(runPollTimer)
      runPollTimer = null
    }
    runPolling.value = false
  }

  function stopTrialPolling(): void {
    if (trialPollTimer !== null) {
      clearTimeout(trialPollTimer)
      trialPollTimer = null
    }
    trialPolling.value = false
  }

  async function loadPackages(): Promise<PackagesSnapshot | null> {
    packagesController?.abort()
    const controller = new AbortController()
    packagesController = controller
    const seq = ++packagesSeq
    packagesLoading.value = true
    packagesError.value = ''
    const res = await requestJson<PackagesSnapshot>('', {
      method: 'GET',
      signal: controller.signal,
      fallbackError: '读取功能包列表失败，请稍后重试',
      parse: parsePackagesSnapshot,
    })
    if (disposed || seq !== packagesSeq) return snapshot.value
    if (packagesController === controller) packagesLoading.value = false
    if (res.ok) {
      snapshot.value = {
        revision: res.revision,
        writable: res.writable,
        management: res.management,
        packages: res.packages,
        examples: res.examples,
      }
      return snapshot.value
    }
    if (res.code !== 'aborted') packagesError.value = res.message
    return null
  }

  async function loadSources(): Promise<PackageDataSource[] | null> {
    sourcesController?.abort()
    const controller = new AbortController()
    sourcesController = controller
    const seq = ++sourcesSeq
    sourcesLoading.value = true
    sourcesError.value = ''
    const res = await requestJson<PackageSourcesSnapshot>('/sources', {
      method: 'GET',
      signal: controller.signal,
      fallbackError: '读取数据来源目录失败，请稍后重试',
      parse: parseSourcesSnapshot,
    })
    if (disposed || seq !== sourcesSeq) return sources.value
    if (sourcesController === controller) sourcesLoading.value = false
    if (res.ok) {
      sources.value = res.sources
      sourcesLoaded.value = true
      return res.sources
    }
    if (res.code !== 'aborted') sourcesError.value = res.message
    return null
  }

  async function loadRuns(): Promise<PackageRunSummary[] | null> {
    runsController?.abort()
    const controller = new AbortController()
    runsController = controller
    const seq = ++runsSeq
    runsLoading.value = true
    runsError.value = ''
    const res = await requestJson<PackageRunsList>('/runs', {
      method: 'GET',
      signal: controller.signal,
      fallbackError: '读取功能包历史记录失败，请稍后重试',
      parse: parseRunsList,
    })
    if (disposed || seq !== runsSeq) return runs.value
    if (runsController === controller) runsLoading.value = false
    if (res.ok) {
      runs.value = res.runs
      return res.runs
    }
    if (res.code !== 'aborted') runsError.value = res.message
    return null
  }

  async function validateManifest(
    manifest: PackageManifest,
  ): Promise<PackageApiResult<PackageValidateResult>> {
    validateController?.abort()
    const controller = new AbortController()
    validateController = controller
    return requestJson<PackageValidateResult>('/validate', {
      method: 'POST',
      body: { manifest },
      signal: controller.signal,
      fallbackError: '校验功能包内容失败，请检查格式后重试',
      parse: parseValidateResult,
    })
  }

  async function mutatePackages(
    subpath: string,
    body: Record<string, unknown>,
    fallbackError: string,
  ): Promise<PackageApiResult<PackagesSnapshot>> {
    if (mutating.value) {
      return { ok: false, status: null, code: 'busy', message: '正在处理上一项操作，请稍候' }
    }
    mutating.value = true
    mutationError.value = ''
    try {
      const res = await requestJson<PackagesSnapshot>(subpath, {
        method: 'POST',
        body,
        fallbackError,
        parse: parsePackagesSnapshot,
      })
      if (disposed) return res
      if (res.ok) {
        snapshot.value = {
          revision: res.revision,
          writable: res.writable,
          management: res.management,
          packages: res.packages,
          examples: res.examples,
        }
        return res
      }
      mutationError.value = res.message
      if (res.status === 409) void loadPackages()
      return res
    } finally {
      if (!disposed) mutating.value = false
    }
  }

  function createDraft(payload: PackageDraftPayload): Promise<PackageApiResult<PackagesSnapshot>> {
    return mutatePackages(
      '/drafts',
      { revision: payload.revision, manifest: payload.manifest },
      '保存草稿版本失败，请稍后重试',
    )
  }

  function enableVersion(
    packageId: string,
    payload: PackageEnablePayload,
  ): Promise<PackageApiResult<PackagesSnapshot>> {
    return mutatePackages(
      `/${encodeURIComponent(packageId)}/enable`,
      {
        revision: payload.revision,
        version: payload.version,
        trialRunId: payload.trialRunId,
        acceptAdded: payload.acceptAdded,
      },
      '启用功能包版本失败，请稍后重试',
    )
  }

  function disablePackage(
    packageId: string,
    payload: PackageDisablePayload,
  ): Promise<PackageApiResult<PackagesSnapshot>> {
    return mutatePackages(
      `/${encodeURIComponent(packageId)}/disable`,
      { revision: payload.revision },
      '停用功能包失败，请稍后重试',
    )
  }

  function rollbackVersion(
    packageId: string,
    payload: PackageRollbackPayload,
  ): Promise<PackageApiResult<PackagesSnapshot>> {
    return mutatePackages(
      `/${encodeURIComponent(packageId)}/rollback`,
      {
        revision: payload.revision,
        version: payload.version,
        acceptAdded: payload.acceptAdded,
      },
      '回退功能包版本失败，请稍后重试',
    )
  }

  function parseRunWrapper(raw: unknown): { run: PackageRun } | null {
    const o = asObj(raw)
    const run = parsePackageRun(o?.run)
    return run ? { run } : null
  }

  function scheduleRunPoll(runId: string, seq: number): void {
    stopRunPolling()
    if (disposed || seq !== currentRunSeq) return
    runPolling.value = true
    runPollTimer = setTimeout(() => {
      runPollTimer = null
      void pollRunOnce(runId, seq)
    }, POLL_INTERVAL_MS)
  }

  async function pollRunOnce(runId: string, seq: number): Promise<void> {
    if (disposed || seq !== currentRunSeq) {
      stopRunPolling()
      return
    }
    currentRunController?.abort()
    const controller = new AbortController()
    currentRunController = controller
    const res = await requestJson<{ run: PackageRun }>(`/runs/${encodeURIComponent(runId)}`, {
      method: 'GET',
      signal: controller.signal,
      fallbackError: '同步运行进度失败，请稍后重试',
      parse: parseRunWrapper,
    })
    if (disposed || seq !== currentRunSeq) return
    if (!res.ok) {
      if (res.code !== 'aborted') {
        currentRunError.value = res.message
        if (res.status === 401 || res.status === 404) {
          stopRunPolling()
          return
        }
        scheduleRunPoll(runId, seq)
      }
      return
    }
    if (res.run.id !== runId) return
    currentRunError.value = ''
    currentRun.value = res.run
    if (isTerminalPackageRunState(res.run.state)) {
      stopRunPolling()
      void loadRuns()
    } else {
      scheduleRunPoll(runId, seq)
    }
  }

  function scheduleTrialPoll(runId: string, seq: number): void {
    stopTrialPolling()
    if (disposed || seq !== trialRunSeq) return
    trialPolling.value = true
    trialPollTimer = setTimeout(() => {
      trialPollTimer = null
      void pollTrialOnce(runId, seq)
    }, POLL_INTERVAL_MS)
  }

  async function pollTrialOnce(runId: string, seq: number): Promise<void> {
    if (disposed || seq !== trialRunSeq) {
      stopTrialPolling()
      return
    }
    trialRunController?.abort()
    const controller = new AbortController()
    trialRunController = controller
    const res = await requestJson<{ run: PackageRun }>(`/runs/${encodeURIComponent(runId)}`, {
      method: 'GET',
      signal: controller.signal,
      fallbackError: '同步试跑进度失败，请稍后重试',
      parse: parseRunWrapper,
    })
    if (disposed || seq !== trialRunSeq) return
    if (!res.ok) {
      if (res.code !== 'aborted') {
        trialRunError.value = res.message
        if (res.status === 401 || res.status === 404) {
          stopTrialPolling()
          return
        }
        scheduleTrialPoll(runId, seq)
      }
      return
    }
    if (res.run.id !== runId) return
    trialRunError.value = ''
    trialRun.value = res.run
    if (isTerminalPackageRunState(res.run.state)) {
      stopTrialPolling()
      void loadPackages()
    } else {
      scheduleTrialPoll(runId, seq)
    }
  }

  async function startTrial(
    packageId: string,
    payload: PackageTrialPayload,
  ): Promise<PackageApiResult<{ run: PackageRun }>> {
    stopTrialPolling()
    trialRunController?.abort()
    const seq = ++trialRunSeq
    trialRunLoading.value = true
    trialRunError.value = ''
    const res = await requestJson<{ run: PackageRun }>(`/${encodeURIComponent(packageId)}/trial`, {
      method: 'POST',
      body: { revision: payload.revision, version: payload.version, inputs: payload.inputs },
      fallbackError: '启动草稿试跑失败，请稍后重试',
      parse: parseRunWrapper,
    })
    if (disposed || seq !== trialRunSeq) return res
    trialRunLoading.value = false
    if (!res.ok) {
      trialRunError.value = res.message
      if (res.status === 409) void loadPackages()
      return res
    }
    trialRun.value = res.run
    void loadPackages()
    if (!isTerminalPackageRunState(res.run.state)) {
      scheduleTrialPoll(res.run.id, seq)
    }
    return res
  }

  async function startRun(
    packageId: string,
    payload: PackageStartRunPayload,
  ): Promise<PackageApiResult<{ run: PackageRun }>> {
    stopRunPolling()
    currentRunController?.abort()
    const seq = ++currentRunSeq
    currentRunLoading.value = true
    currentRunError.value = ''
    const res = await requestJson<{ run: PackageRun }>(`/${encodeURIComponent(packageId)}/run`, {
      method: 'POST',
      body: { version: payload.version, inputs: payload.inputs },
      fallbackError: '启动功能包运行失败，请稍后重试',
      parse: parseRunWrapper,
    })
    if (disposed || seq !== currentRunSeq) return res
    currentRunLoading.value = false
    if (!res.ok) {
      currentRunError.value = res.message
      if (res.status === 409) void loadPackages()
      return res
    }
    currentRun.value = res.run
    void loadRuns()
    if (!isTerminalPackageRunState(res.run.state)) {
      scheduleRunPoll(res.run.id, seq)
    }
    return res
  }

  async function openRun(runId: string): Promise<PackageApiResult<{ run: PackageRun }>> {
    stopRunPolling()
    currentRunController?.abort()
    const controller = new AbortController()
    currentRunController = controller
    const seq = ++currentRunSeq
    currentRunLoading.value = true
    currentRunError.value = ''
    const res = await requestJson<{ run: PackageRun }>(`/runs/${encodeURIComponent(runId)}`, {
      method: 'GET',
      signal: controller.signal,
      fallbackError: '读取运行记录失败，请稍后重试',
      parse: parseRunWrapper,
    })
    if (disposed || seq !== currentRunSeq) return res
    if (currentRunController === controller) currentRunLoading.value = false
    if (!res.ok) {
      if (res.code !== 'aborted') currentRunError.value = res.message
      return res
    }
    if (res.run.id !== runId) {
      return { ok: false, status: null, code: 'stale', message: '运行记录已切换' }
    }
    currentRun.value = res.run
    if (!isTerminalPackageRunState(res.run.state)) {
      scheduleRunPoll(res.run.id, seq)
    }
    return res
  }

  async function stopRun(
    runId: string,
    target: 'run' | 'trial' = 'run',
  ): Promise<PackageApiResult<{ run: PackageRun }>> {
    if (stoppingRun.value) {
      return { ok: false, status: null, code: 'busy', message: '正在停止当前任务，请稍候' }
    }
    stoppingRun.value = true
    const expectedSeq = target === 'trial' ? trialRunSeq : currentRunSeq
    try {
      const res = await requestJson<{ run: PackageRun }>(
        `/runs/${encodeURIComponent(runId)}/stop`,
        {
          method: 'POST',
          body: {},
          fallbackError: '停止任务失败，请稍后重试',
          parse: parseRunWrapper,
        },
      )
      if (disposed) return res
      if (!res.ok) {
        if (target === 'trial') trialRunError.value = res.message
        else currentRunError.value = res.message
        return res
      }
      if (target === 'trial' && expectedSeq === trialRunSeq && trialRun.value?.id === runId) {
        trialRun.value = res.run
        if (isTerminalPackageRunState(res.run.state)) {
          stopTrialPolling()
          void loadPackages()
        }
      } else if (target === 'run' && expectedSeq === currentRunSeq && currentRun.value?.id === runId) {
        currentRun.value = res.run
        if (isTerminalPackageRunState(res.run.state)) {
          stopRunPolling()
          void loadRuns()
        }
      }
      return res
    } finally {
      if (!disposed) stoppingRun.value = false
    }
  }

  function clearCurrentRun(): void {
    currentRunSeq += 1
    stopRunPolling()
    currentRunController?.abort()
    currentRun.value = null
    currentRunLoading.value = false
    currentRunError.value = ''
  }

  function clearTrialRun(): void {
    trialRunSeq += 1
    stopTrialPolling()
    trialRunController?.abort()
    trialRun.value = null
    trialRunLoading.value = false
    trialRunError.value = ''
  }

  function abortAll(): void {
    stopRunPolling()
    stopTrialPolling()
    packagesController?.abort()
    sourcesController?.abort()
    runsController?.abort()
    currentRunController?.abort()
    trialRunController?.abort()
    validateController?.abort()
  }

  onBeforeUnmount(() => {
    disposed = true
    abortAll()
  })

  return {
    snapshot,
    packages,
    activePackages,
    examples,
    revision,
    writable,
    management,
    packagesLoading,
    packagesError,
    sources,
    sourcesLoaded,
    sourcesLoading,
    sourcesError,
    delayedSourceKeys,
    runs,
    runsLoading,
    runsError,
    currentRun,
    currentRunLoading,
    currentRunError,
    runPolling,
    trialRun,
    trialRunLoading,
    trialRunError,
    trialPolling,
    mutating,
    mutationError,
    stoppingRun,
    loadPackages,
    loadSources,
    loadRuns,
    validateManifest,
    createDraft,
    startTrial,
    enableVersion,
    disablePackage,
    rollbackVersion,
    startRun,
    openRun,
    stopRun,
    clearCurrentRun,
    clearTrialRun,
    abortAll,
  }
}
