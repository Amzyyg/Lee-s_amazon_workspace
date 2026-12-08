// Response validation of the admin group. Every parser rejects a payload that contradicts the request or the contract
// instead of rendering it, so a foreign row, a non-allowlisted dataset, a leaked secret or a re-labelled state can never
// reach the screen. Nothing here invents a value: null stays null and "unknown" is never turned into 0.
const fail = (path, rule) => { throw new Error(`响应校验失败：${path} ${rule}`) }
export const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const obj = (value, path) => { if (!isRecord(value)) fail(path, '不是对象'); return value }
const list = (value, path) => { if (!Array.isArray(value)) fail(path, '不是列表'); return value }
const str = (value, path) => { if (typeof value !== 'string') fail(path, '缺少文本'); return value }
const strOrNull = (value, path) => value === null || value === undefined ? null : str(value, path)
const bool = (value, path) => { if (typeof value !== 'boolean') fail(path, '不是布尔值'); return value }
const int = (value, path) => { if (!Number.isInteger(value)) fail(path, '不是整数'); return value }
const intOrNull = (value, path) => value === null || value === undefined ? null : int(value, path)
const decOrNull = (value, path) => {
  if (value === null || value === undefined) return null
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (typeof value !== 'string' || !/^-?\d+(\.\d+)?$/.test(value)) fail(path, '不是十进制字符串')
  return value
}
const oneOf = (value, allowed, path) => { if (!allowed.includes(value)) fail(path, `取值未知（${String(value)}）`); return value }
const strList = (value, path) => list(value, path).map((item, index) => str(item, `${path}[${index}]`))
const echo = (value, expected, path) => {
  const found = obj(value, path)
  for (const [key, wanted] of Object.entries(expected)) {
    if (wanted === undefined) continue
    if (JSON.stringify(found[key]) !== JSON.stringify(wanted)) fail(`${path}.${key}`, `与请求不一致（请求 ${JSON.stringify(wanted)}，响应 ${JSON.stringify(found[key])}）`)
  }
  return found
}

// ------------------------------------------------------------------ data exploration (AC-DAT-08/09/11)

export const datasetLayers = ['raw', 'core', 'mart']
export const valueStates = ['present', 'null', 'emptyString', 'unknown', 'redacted', 'zero']

function dataset(raw, path) {
  const row = obj(raw, path)
  return {
    datasetId: str(row.datasetId, `${path}.datasetId`),
    displayName: str(row.displayName, `${path}.displayName`),
    layer: oneOf(row.layer, datasetLayers, `${path}.layer`),
    description: strOrNull(row.description, `${path}.description`),
    isProtected: bool(row.isProtected, `${path}.isProtected`),
    protectionReason: strOrNull(row.protectionReason, `${path}.protectionReason`),
    rowCountEstimate: intOrNull(row.rowCountEstimate, `${path}.rowCountEstimate`),
    recordOrderingRule: strOrNull(row.recordOrderingRule, `${path}.recordOrderingRule`),
    freshnessAsOf: strOrNull(row.freshnessAsOf, `${path}.freshnessAsOf`),
    allowlisted: bool(row.allowlisted, `${path}.allowlisted`),
  }
}

/** A cell keeps its value state and its full value consistent; a shortened full value is rejected, never shown. */
export function parseCell(raw, path) {
  const row = obj(raw, path)
  const cell = {
    valueState: oneOf(row.valueState, valueStates, `${path}.valueState`),
    display: str(row.display, `${path}.display`),
    fullValue: strOrNull(row.fullValue, `${path}.fullValue`),
    isJson: bool(row.isJson, `${path}.isJson`),
    length: intOrNull(row.length, `${path}.length`),
  }
  const { valueState, fullValue } = cell
  if ((valueState === 'null' || valueState === 'redacted' || valueState === 'unknown') && fullValue !== null) fail(`${path}.fullValue`, `${valueState} 不允许携带完整值`)
  if (valueState === 'emptyString' && fullValue !== '') fail(`${path}.fullValue`, 'emptyString 必须是空字符串')
  if ((valueState === 'present' || valueState === 'zero') && fullValue === null) fail(`${path}.fullValue`, `${valueState} 必须携带完整值`)
  if (fullValue !== null && cell.length !== null && fullValue.length !== cell.length) fail(`${path}.fullValue`, '长度与声明不一致（可能被截断）')
  return cell
}

export function parseCatalog(raw, query) {
  const response = obj(raw, '$')
  echo(response.queryEcho, { text: query.text ?? '', layer: query.layer ?? 'all' }, '$.queryEcho')
  const rows = list(response.rows, '$.rows').map((row, index) => {
    const entry = dataset(row, `$.rows[${index}]`)
    if (!entry.allowlisted) fail(`$.rows[${index}].allowlisted`, '数据集不在白名单内')
    return entry
  })
  return { rows, count: intOrNull(response.count, '$.count'), page: int(response.page, '$.page'), pageSize: int(response.pageSize, '$.pageSize'), warnings: response.warnings === undefined ? [] : strList(response.warnings, '$.warnings') }
}

export function parseDatasetItem(raw, datasetId) {
  const response = obj(raw, '$')
  echo(response.queryEcho, { datasetId }, '$.queryEcho')
  if (response.item === null || response.item === undefined) return null
  const item = dataset(response.item, '$.item')
  if (item.datasetId !== datasetId) fail('$.item.datasetId', '与请求的数据集不一致')
  if (!item.allowlisted) fail('$.item.allowlisted', '数据集不在白名单内')
  return item
}

export function parseSchema(raw, datasetId) {
  const response = obj(raw, '$')
  echo(response.queryEcho, { datasetId }, '$.queryEcho')
  const rows = list(response.rows, '$.rows').map((row, index) => {
    const field = obj(row, `$.rows[${index}]`)
    return {
      fieldName: str(field.fieldName, `$.rows[${index}].fieldName`),
      dataType: str(field.dataType, `$.rows[${index}].dataType`),
      explanation: strOrNull(field.explanation, `$.rows[${index}].explanation`),
      isRedacted: bool(field.isRedacted, `$.rows[${index}].isRedacted`),
      nullable: bool(field.nullable, `$.rows[${index}].nullable`),
    }
  })
  return { rows, count: intOrNull(response.count, '$.count'), warnings: response.warnings === undefined ? [] : strList(response.warnings, '$.warnings') }
}

export function parsePreview(raw, query) {
  const response = obj(raw, '$')
  echo(response.queryEcho, { datasetId: query.datasetId, page: query.page, pageSize: query.pageSize }, '$.queryEcho')
  const fields = strList(response.fields, '$.fields')
  const rows = list(response.rows, '$.rows').map((row, index) => {
    const record = obj(row, `$.rows[${index}]`)
    const cells = {}
    for (const [field, cell] of Object.entries(record)) cells[field] = parseCell(cell, `$.rows[${index}].${field}`)
    return cells
  })
  return {
    fields,
    rows,
    page: int(response.page, '$.page'),
    pageSize: int(response.pageSize, '$.pageSize'),
    // Preview rows are not a counted report: a null count stays null and the pager never shows a total.
    count: intOrNull(response.count, '$.count'),
    recordOrderingRule: strOrNull(response.recordOrderingRule, '$.recordOrderingRule'),
    warnings: response.warnings === undefined ? [] : strList(response.warnings, '$.warnings'),
  }
}

// ------------------------------------------------------------------ collection (AC-COL-05..10)

export const collectionKeys = ['recentTwoDayAdsSales', 'todaySpSales', 'salesYesterdayToday']
export const collectionStates = ['pending', 'queued', 'running', 'succeeded', 'partial', 'failed']
export const activeCollectionStates = ['pending', 'queued', 'running']
export const blockCodes = ['backfillActive', 'sourceIncomplete', 'timezoneUnverified', 'schedulerUnreachable', 'notConfigured', 'activeRun', 'other']
export const backfillPhases = ['initial60Day', 'sixMonthBackfill']

function runWindow(raw, path) {
  const window = obj(raw, path)
  return { start: str(window.start, `${path}.start`), end: str(window.end, `${path}.end`), timezone: str(window.timezone, `${path}.timezone`) }
}

export function parseCollectionRun(raw, path) {
  const row = obj(raw, path)
  return {
    runId: str(row.runId, `${path}.runId`),
    capabilityKey: oneOf(row.capabilityKey, collectionKeys, `${path}.capabilityKey`),
    state: oneOf(row.state, collectionStates, `${path}.state`),
    progress: decOrNull(row.progress, `${path}.progress`),
    requestedAt: strOrNull(row.requestedAt, `${path}.requestedAt`),
    startedAt: strOrNull(row.startedAt, `${path}.startedAt`),
    finishedAt: strOrNull(row.finishedAt, `${path}.finishedAt`),
    errorSummary: strOrNull(row.errorSummary, `${path}.errorSummary`),
    warnings: row.warnings === undefined || row.warnings === null ? [] : strList(row.warnings, `${path}.warnings`),
    window: row.window === undefined || row.window === null ? null : runWindow(row.window, `${path}.window`),
  }
}

function capability(raw, path) {
  const row = obj(raw, path)
  return {
    capabilityKey: oneOf(row.capabilityKey, collectionKeys, `${path}.capabilityKey`),
    label: str(row.label, `${path}.label`),
    windowDescription: str(row.windowDescription, `${path}.windowDescription`),
    available: bool(row.available, `${path}.available`),
    unavailableReason: strOrNull(row.unavailableReason, `${path}.unavailableReason`),
    activeRunId: strOrNull(row.activeRunId, `${path}.activeRunId`),
    // An absent block code means the server did not classify the block; the page never derives one.
    blockCode: row.blockCode === undefined || row.blockCode === null ? null : oneOf(row.blockCode, blockCodes, `${path}.blockCode`),
  }
}

export function parseCollectionStatus(raw) {
  const response = obj(raw, '$')
  const item = obj(response.item, '$.item')
  const backfill = item.backfill === null || item.backfill === undefined ? null : (() => {
    const row = obj(item.backfill, '$.item.backfill')
    return {
      active: bool(row.active, '$.item.backfill.active'),
      description: strOrNull(row.description, '$.item.backfill.description'),
      phase: row.phase === undefined || row.phase === null ? null : oneOf(row.phase, backfillPhases, '$.item.backfill.phase'),
    }
  })()
  return {
    capabilities: list(item.capabilities, '$.item.capabilities').map((row, index) => capability(row, `$.item.capabilities[${index}]`)),
    latestRuns: item.latestRuns === undefined || item.latestRuns === null ? [] : list(item.latestRuns, '$.item.latestRuns').map((row, index) => parseCollectionRun(row, `$.item.latestRuns[${index}]`)),
    backfill,
    checkedAt: strOrNull(item.checkedAt, '$.item.checkedAt'),
    completeness: response.completeness === undefined ? null : str(response.completeness, '$.completeness'),
    unavailableReason: strOrNull(response.unavailableReason, '$.unavailableReason'),
  }
}

export function parseRunHistory(raw, query) {
  const response = obj(raw, '$')
  echo(response.queryEcho, { page: query.page, pageSize: query.pageSize }, '$.queryEcho')
  return {
    rows: list(response.rows, '$.rows').map((row, index) => parseCollectionRun(row, `$.rows[${index}]`)),
    count: intOrNull(response.count, '$.count'),
    page: int(response.page, '$.page'),
    pageSize: int(response.pageSize, '$.pageSize'),
  }
}

// ------------------------------------------------------------------ shared MCP services (keys / catalogue / usage)

export const providerIds = ['xydc', 'sellersprite', 'sorftime-legacy']
export const moduleKeys = ['marketTraffic', 'top100', 'keywordMonitoring', 'competitorMonitoring', 'ownedAsin']
export const usageUnits = ['credits', 'request', 'callConsumption']
export const opsRunStates = ['pending', 'processing', 'completed', 'failed', 'stopped']
export const runChannels = ['manual', 'schedule']
export const siteCodes = ['UK', 'DE', 'FR', 'IT', 'ES']
export const credentialStates = ['active', 'invalid', 'disabled']
export const chargeStates = ['estimated', 'confirmed', 'unknown', 'notCharged']
export const granularities = ['daily', 'weekly']
const provider = (value, path) => oneOf(value, providerIds, path)
const site = (value, path) => oneOf(value, siteCodes, path)
const isoDate = (value, path) => { const text = str(value, path); if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) fail(path, '不是 yyyy-MM-dd'); return text }

/** A masked credential row; a response that carries a secret field is rejected instead of being held in memory. */
export function parseCredential(raw, path) {
  const row = obj(raw, path)
  if ('secret' in row) fail(`${path}.secret`, '响应不得包含密钥')
  return {
    credentialId: str(row.credentialId, `${path}.credentialId`),
    providerId: provider(row.providerId, `${path}.providerId`),
    maskedHint: str(row.maskedHint, `${path}.maskedHint`),
    priority: int(row.priority, `${path}.priority`),
    state: oneOf(row.state, credentialStates, `${path}.state`),
    createdAt: str(row.createdAt, `${path}.createdAt`),
    updatedAt: str(row.updatedAt, `${path}.updatedAt`),
    lastInvalidAt: strOrNull(row.lastInvalidAt, `${path}.lastInvalidAt`),
  }
}

const ring = (raw, path) => {
  const row = obj(raw, path)
  if ('secret' in row) fail(`${path}.secret`, '响应不得包含密钥')
  return { providerId: provider(row.providerId, `${path}.providerId`), active: int(row.active, `${path}.active`), invalid: int(row.invalid, `${path}.invalid`), disabled: int(row.disabled, `${path}.disabled`), total: int(row.total, `${path}.total`) }
}

function providerInfo(raw, path) {
  const row = obj(raw, path)
  return {
    providerId: provider(row.providerId, `${path}.providerId`),
    name: str(row.name, `${path}.name`),
    interfaceId: str(row.interfaceId, `${path}.interfaceId`),
    unit: oneOf(row.unit, usageUnits, `${path}.unit`),
    unitLabel: str(row.unitLabel, `${path}.unitLabel`),
    countingRule: str(row.countingRule, `${path}.countingRule`),
    state: oneOf(row.state, ['documented', 'schemaUnconfirmed'], `${path}.state`),
    unavailableReason: strOrNull(row.unavailableReason, `${path}.unavailableReason`),
  }
}

function consumer(raw, path) {
  const row = obj(raw, path)
  return { moduleKey: oneOf(row.moduleKey, moduleKeys, `${path}.moduleKey`), label: str(row.label, `${path}.label`), providerId: provider(row.providerId, `${path}.providerId`), interfaceId: str(row.interfaceId, `${path}.interfaceId`) }
}

/** The consumers nested in a provider carry no providerId (the provider is the parent). */
function providerConsumer(raw, path) {
  const row = obj(raw, path)
  return { moduleKey: oneOf(row.moduleKey, moduleKeys, `${path}.moduleKey`), label: str(row.label, `${path}.label`), interfaceId: str(row.interfaceId, `${path}.interfaceId`) }
}

export function parseSharedOptions(raw) {
  const row = obj(raw, 'options')
  const limits = obj(row.usageLimits, 'options.usageLimits')
  return {
    providers: list(row.providers, 'options.providers').map((value, index) => {
      const base = providerInfo(value, `options.providers[${index}]`)
      const credentials = list(obj(value, `options.providers[${index}]`).credentials, `options.providers[${index}].credentials`).map((item, at) => parseCredential(item, `options.providers[${index}].credentials[${at}]`))
      if (credentials.some((item) => item.providerId !== base.providerId)) fail(`options.providers[${index}].credentials`, '数据源不一致')
      const counts = ring(obj(value, `options.providers[${index}]`).ring, `options.providers[${index}].ring`)
      if (counts.providerId !== base.providerId) fail(`options.providers[${index}].ring.providerId`, '数据源不一致')
      return { ...base, credentials, ring: counts, consumers: list(obj(value, `options.providers[${index}]`).consumers, `options.providers[${index}].consumers`).map((item, at) => providerConsumer(item, `options.providers[${index}].consumers[${at}]`)) }
    }),
    modules: list(row.modules, 'options.modules').map((value, index) => {
      const module = obj(value, `options.modules[${index}]`)
      return { moduleKey: oneOf(module.moduleKey, moduleKeys, `options.modules[${index}].moduleKey`), label: str(module.label, `options.modules[${index}].label`), state: oneOf(module.state, ['implemented', 'notImplemented', 'blocked'], `options.modules[${index}].state`), unavailableReason: strOrNull(module.unavailableReason, `options.modules[${index}].unavailableReason`) }
    }),
    consumers: list(row.consumers, 'options.consumers').map((value, index) => consumer(value, `options.consumers[${index}]`)),
    projects: list(row.projects, 'options.projects').map((value, index) => {
      const project = obj(value, `options.projects[${index}]`)
      return {
        projectId: str(project.projectId, `options.projects[${index}].projectId`),
        name: str(project.name, `options.projects[${index}].name`),
        active: bool(project.active, `options.projects[${index}].active`),
        sites: list(project.sites, `options.projects[${index}].sites`).map((item, at) => {
          const entry = obj(item, `options.projects[${index}].sites[${at}]`)
          return { siteCode: site(entry.siteCode, `options.projects[${index}].sites[${at}].siteCode`), label: str(entry.label, `options.projects[${index}].sites[${at}].label`), active: bool(entry.active, `options.projects[${index}].sites[${at}].active`) }
        }),
      }
    }),
    sites: list(row.sites, 'options.sites').map((value, index) => {
      const entry = obj(value, `options.sites[${index}]`)
      return { siteCode: site(entry.siteCode, `options.sites[${index}].siteCode`), label: str(entry.label, `options.sites[${index}].label`) }
    }),
    runStates: list(row.runStates, 'options.runStates').map((value, index) => oneOf(value, opsRunStates, `options.runStates[${index}]`)),
    channels: list(row.channels, 'options.channels').map((value, index) => oneOf(value, runChannels, `options.channels[${index}]`)),
    usageLimits: { dailyMaxDays: int(limits.dailyMaxDays, 'options.usageLimits.dailyMaxDays'), weeklyMaxWeeks: int(limits.weeklyMaxWeeks, 'options.usageLimits.weeklyMaxWeeks') },
    businessTimeZone: str(row.businessTimeZone, 'options.businessTimeZone'),
    businessDate: isoDate(row.businessDate, 'options.businessDate'),
    asOf: strOrNull(row.asOf, 'options.asOf'),
  }
}

export function parseRun(raw, path = 'run') {
  const row = obj(raw, path)
  const window = row.resolvedWindow === null || row.resolvedWindow === undefined ? null : (() => {
    const value = obj(row.resolvedWindow, `${path}.resolvedWindow`)
    return { from: isoDate(value.from, `${path}.resolvedWindow.from`), to: isoDate(value.to, `${path}.resolvedWindow.to`) }
  })()
  return {
    runId: str(row.runId, `${path}.runId`),
    moduleKey: oneOf(row.moduleKey, moduleKeys, `${path}.moduleKey`),
    projectId: str(row.projectId, `${path}.projectId`),
    siteCode: site(row.siteCode, `${path}.siteCode`),
    projectName: strOrNull(row.projectName, `${path}.projectName`),
    projectActive: bool(row.projectActive, `${path}.projectActive`),
    siteActive: bool(row.siteActive, `${path}.siteActive`),
    channel: oneOf(row.channel, runChannels, `${path}.channel`),
    interfaceId: strOrNull(row.interfaceId, `${path}.interfaceId`),
    providerId: row.providerId === null || row.providerId === undefined ? null : provider(row.providerId, `${path}.providerId`),
    state: oneOf(row.state, opsRunStates, `${path}.state`),
    requestedAt: str(row.requestedAt, `${path}.requestedAt`),
    startedAt: strOrNull(row.startedAt, `${path}.startedAt`),
    finishedAt: strOrNull(row.finishedAt, `${path}.finishedAt`),
    progress: decOrNull(row.progress, `${path}.progress`),
    resolvedWindow: window,
    errorCode: strOrNull(row.errorCode, `${path}.errorCode`),
    errorMessage: strOrNull(row.errorMessage, `${path}.errorMessage`),
    notes: row.notes === undefined || row.notes === null ? [] : strList(row.notes, `${path}.notes`),
    missingWeeks: row.missingWeeks === undefined || row.missingWeeks === null ? [] : list(row.missingWeeks, `${path}.missingWeeks`).map((item, index) => {
      const week = obj(item, `${path}.missingWeeks[${index}]`)
      return { periodFrom: isoDate(week.periodFrom, `${path}.missingWeeks[${index}].periodFrom`), periodTo: isoDate(week.periodTo, `${path}.missingWeeks[${index}].periodTo`) }
    }),
  }
}

/** Throws unless a row belongs to every requested filter: a late or foreign answer is never rendered. */
function matches(path, filters, row) {
  for (const key of ['providerId', 'interfaceId', 'moduleKey', 'projectId', 'siteCode']) {
    const wanted = filters[key]
    if (wanted !== null && wanted !== undefined && row[key] !== wanted) fail(`${path}.${key}`, `与筛选不一致（筛选 ${wanted}）`)
  }
}

export function parseRunsPage(raw, query) {
  const response = obj(raw, '$')
  echo(response.queryEcho, { projectId: query.projectId, siteCode: query.siteCode, moduleKey: query.moduleKey, providerId: query.providerId, interfaceId: query.interfaceId, channel: query.channel }, '$.queryEcho')
  if (int(response.offset, '$.offset') !== query.offset) fail('$.offset', '与请求不一致')
  const runs = list(response.runs, '$.runs').map((row, index) => {
    const run = parseRun(row, `$.runs[${index}]`)
    matches(`$.runs[${index}]`, query, run)
    if (query.states.length > 0 && !query.states.includes(run.state)) fail(`$.runs[${index}].state`, '不在请求的状态内')
    if (query.channel !== null && run.channel !== query.channel) fail(`$.runs[${index}].channel`, '不在请求的通道内')
    return run
  })
  return { runs, limit: int(response.limit, '$.limit'), offset: int(response.offset, '$.offset'), hasMore: bool(response.hasMore, '$.hasMore'), businessDate: isoDate(response.businessDate, '$.businessDate') }
}

export function parseUsagePage(raw, query) {
  const response = obj(raw, '$')
  echo(response.queryEcho, { projectId: query.projectId, siteCode: query.siteCode, moduleKey: query.moduleKey, providerId: query.providerId, interfaceId: query.interfaceId, granularity: query.granularity, from: query.from, to: query.to }, '$.queryEcho')
  if (oneOf(response.granularity, granularities, '$.granularity') !== query.granularity) fail('$.granularity', '与请求不一致')
  const rows = list(response.rows, '$.rows').map((value, index) => {
    const row = obj(value, `$.rows[${index}]`)
    const parsed = {
      periodStart: isoDate(row.periodStart, `$.rows[${index}].periodStart`),
      periodEnd: isoDate(row.periodEnd, `$.rows[${index}].periodEnd`),
      projectId: str(row.projectId, `$.rows[${index}].projectId`),
      siteCode: site(row.siteCode, `$.rows[${index}].siteCode`),
      projectName: strOrNull(row.projectName, `$.rows[${index}].projectName`),
      projectActive: bool(row.projectActive, `$.rows[${index}].projectActive`),
      siteActive: bool(row.siteActive, `$.rows[${index}].siteActive`),
      moduleKey: oneOf(row.moduleKey, moduleKeys, `$.rows[${index}].moduleKey`),
      providerId: provider(row.providerId, `$.rows[${index}].providerId`),
      interfaceId: str(row.interfaceId, `$.rows[${index}].interfaceId`),
      unit: oneOf(row.unit, usageUnits, `$.rows[${index}].unit`),
      unitLabel: str(row.unitLabel, `$.rows[${index}].unitLabel`),
      chargeState: oneOf(row.chargeState, chargeStates, `$.rows[${index}].chargeState`),
      // null = unknown charge; it is rendered as unknown and never counted as zero.
      quantity: decOrNull(row.quantity, `$.rows[${index}].quantity`),
      attempts: int(row.attempts, `$.rows[${index}].attempts`),
      sentRequests: int(row.sentRequests, `$.rows[${index}].sentRequests`),
      failedSends: int(row.failedSends, `$.rows[${index}].failedSends`),
      notSentAttempts: int(row.notSentAttempts, `$.rows[${index}].notSentAttempts`),
      notes: row.notes === undefined || row.notes === null ? [] : strList(row.notes, `$.rows[${index}].notes`),
    }
    matches(`$.rows[${index}]`, query, parsed)
    return parsed
  })
  return { granularity: query.granularity, rows, appliedFrom: isoDate(response.appliedFrom, '$.appliedFrom'), appliedTo: isoDate(response.appliedTo, '$.appliedTo'), businessDate: isoDate(response.businessDate, '$.businessDate') }
}

export const parseCredentialResponse = (raw) => parseCredential(obj(raw, 'body').credential, 'credential')
export const parseDeleted = (raw, credentialId) => {
  const row = obj(raw, 'body')
  if (row.credentialId !== credentialId) fail('body.credentialId', '与请求不一致')
  if (row.deleted !== true) fail('body.deleted', '不是 true')
  return true
}

// ------------------------------------------------------------------ model & translation settings

export const modelPurposes = ['translation', 'jev']
export const syncStates = ['notConfigured', 'pending', 'synced', 'failed']
export const automationRunStatuses = ['running', 'completed', 'partial', 'failed']

export function parseModelCredential(raw, path = 'credential') {
  const row = obj(raw, path)
  if ('secret' in row) fail(`${path}.secret`, '响应不得包含密钥')
  return {
    id: str(row.id, `${path}.id`),
    purpose: oneOf(row.purpose, modelPurposes, `${path}.purpose`),
    channel: str(row.channel, `${path}.channel`),
    baseUrl: str(row.baseUrl, `${path}.baseUrl`),
    model: str(row.model, `${path}.model`),
    secretHint: str(row.secretHint, `${path}.secretHint`),
    enabled: bool(row.enabled, `${path}.enabled`),
    priority: int(row.priority, `${path}.priority`),
  }
}

export function parseModelSettings(raw) {
  const row = obj(raw, 'settings')
  const group = (purpose) => {
    const rows = list(row[purpose], purpose).map((value, index) => parseModelCredential(value, `${purpose}[${index}]`))
    if (rows.some((item) => item.purpose !== purpose)) fail(purpose, '包含其他用途的凭证')
    if (new Set(rows.map((item) => item.id)).size !== rows.length) fail(purpose, 'ID 重复')
    return rows.sort((a, b) => a.priority - b.priority)
  }
  return { translation: group('translation'), jev: group('jev'), jevStatus: oneOf(row.jevStatus, ['pending', 'implemented'], 'jevStatus') }
}

export const parseModelCredentialResponse = (raw) => parseModelCredential(obj(raw, 'body').credential)
export const parseModelRemoved = (raw) => {
  const row = obj(raw, 'body')
  if (row.removed !== true) fail('body.removed', '不是 true')
  return true
}

export const parseSync = (raw, path = 'sync') => {
  const row = obj(raw, path)
  return { state: oneOf(row.state, syncStates, `${path}.state`), desiredRevision: strOrNull(row.desiredRevision, `${path}.desiredRevision`), appliedRevision: strOrNull(row.appliedRevision, `${path}.appliedRevision`), lastSyncedAt: strOrNull(row.lastSyncedAt, `${path}.lastSyncedAt`), errorCode: strOrNull(row.errorCode, `${path}.errorCode`) }
}

export function parseSyncResult(raw) {
  const row = obj(raw, 'body')
  if (row.synced !== true) fail('body.synced', '不是 true')
  return { synced: true, sync: parseSync(row.sync, 'sync') }
}

const count = (value, path) => { const parsed = int(value, path); if (parsed < 0) fail(path, '不是非负整数'); return parsed }

export function parseAutomation(raw) {
  const row = obj(raw, 'automation')
  const counts = obj(row.counts, 'automation.counts')
  const schedule = obj(row.schedule, 'automation.schedule')
  const lastRun = row.lastRun === null || row.lastRun === undefined ? null : (() => {
    const run = obj(row.lastRun, 'automation.lastRun')
    const status = oneOf(run.status, automationRunStatuses, 'automation.lastRun.status')
    const finishedAt = strOrNull(run.finishedAt, 'automation.lastRun.finishedAt')
    if (status === 'running' && finishedAt !== null) fail('automation.lastRun.finishedAt', '运行中不得有结束时间')
    return {
      startedAt: str(run.startedAt, 'automation.lastRun.startedAt'),
      finishedAt,
      status,
      translated: count(run.translated, 'automation.lastRun.translated'),
      failed: count(run.failed, 'automation.lastRun.failed'),
      channels: list(run.channels, 'automation.lastRun.channels').map((value, index) => {
        const entry = obj(value, `automation.lastRun.channels[${index}]`)
        return { channel: str(entry.channel, `automation.lastRun.channels[${index}].channel`), model: strOrNull(entry.model, `automation.lastRun.channels[${index}].model`), translated: count(entry.translated, `automation.lastRun.channels[${index}].translated`), failed: count(entry.failed, `automation.lastRun.channels[${index}].failed`), errorCode: strOrNull(entry.errorCode, `automation.lastRun.channels[${index}].errorCode`) }
      }),
    }
  })()
  const intervalMinutes = count(row.intervalMinutes, 'automation.intervalMinutes')
  if (intervalMinutes < 1) fail('automation.intervalMinutes', '不是正整数')
  return {
    enabled: bool(row.enabled, 'automation.enabled'),
    intervalMinutes,
    sync: parseSync(row.sync, 'automation.sync'),
    counts: {
      total: count(counts.total, 'automation.counts.total'),
      cached: count(counts.cached, 'automation.counts.cached'),
      pending: count(counts.pending, 'automation.counts.pending'),
      failed: count(counts.failed, 'automation.counts.failed'),
      excluded: count(counts.excluded, 'automation.counts.excluded'),
    },
    lastRun,
    schedule: { configured: bool(schedule.configured, 'automation.schedule.configured'), enabled: bool(schedule.enabled, 'automation.schedule.enabled'), cron: strOrNull(schedule.cron, 'automation.schedule.cron'), reason: strOrNull(schedule.reason, 'automation.schedule.reason') },
  }
}

export function parseAutomationRun(raw) {
  const row = obj(raw, 'body')
  const accepted = bool(row.accepted, 'body.accepted'), alreadyRunning = bool(row.alreadyRunning, 'body.alreadyRunning')
  if (!accepted && !alreadyRunning) fail('body', '既未受理也非已在运行')
  return { accepted, alreadyRunning, requestId: strOrNull(row.requestId, 'body.requestId') }
}
