// JEV search-term judgement API. Every response is strictly parsed: a missing/extra field, an unknown label, a confidence
// outside 0..1 or a metric map with a non-string value is a typed error (ApiError kind "invalid"), never a substituted
// judgement. Two explicit endpoints exist, and only POST /ads/jev/judge can reach a provider.
import { ApiError, getJson, postJson, type QueryParams } from './http'
import { endpoints } from './endpoints'
import type { TermWindowId } from '../types/adsWorkflow'
import {
  JEV_DATA_LABELS,
  JEV_SEMANTIC_LABELS,
  type JevAttribution,
  type JevCellState,
  type JevCoverage,
  type JevDataLabel,
  type JevDecision,
  type JevDecisionStatus,
  type JevJudgeRequest,
  type JevKind,
  type JevLabel,
  type JevModelOption,
  type JevOptions,
  type JevProductEvidence,
  type JevResponse,
  type JevScopeEcho,
  type JevSemanticLabel,
  type JevTermResult,
  type JevWindowEvidence,
} from '../types/jevJudgement'

class InvalidJev extends Error {}

const rec = (raw: unknown, path: string): Record<string, unknown> => {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) throw new InvalidJev(`${path} must be an object`)
  return raw as Record<string, unknown>
}
const arr = (raw: unknown, path: string): unknown[] => {
  if (!Array.isArray(raw)) throw new InvalidJev(`${path} must be an array`)
  return raw
}
const str = (raw: unknown, path: string): string => {
  if (typeof raw !== 'string') throw new InvalidJev(`${path} must be a string`)
  return raw
}
const strOrNull = (raw: unknown, path: string): string | null => {
  if (raw === null || raw === undefined) return null
  return str(raw, path)
}
const numOrNull = (raw: unknown, path: string): number | null => {
  if (raw === null || raw === undefined) return null
  if (typeof raw !== 'number' || !Number.isFinite(raw)) throw new InvalidJev(`${path} must be a number`)
  return raw
}
const int = (raw: unknown, path: string): number => {
  if (typeof raw !== 'number' || !Number.isInteger(raw)) throw new InvalidJev(`${path} must be an integer`)
  return raw
}
const bool = (raw: unknown, path: string): boolean => {
  if (typeof raw !== 'boolean') throw new InvalidJev(`${path} must be a boolean`)
  return raw
}
const oneOf = <T extends string>(raw: unknown, path: string, values: readonly T[]): T => {
  const value = str(raw, path)
  if (!(values as readonly string[]).includes(value)) throw new InvalidJev(`${path} has an unknown value`)
  return value as T
}
const strArr = (raw: unknown, path: string): string[] => arr(raw, path).map((item, index) => str(item, `${path}[${index}]`))

const WINDOW_KEYS = ['selected', 'd7', 'd30', 'd60'] as const
const COVERAGE_STATES = ['complete', 'partial', 'unavailable'] as const
const CELL_STATES = ['present', 'noRecord', 'uncovered'] as const
const DECISION_STATUSES = ['judged', 'cached', 'gated', 'failed', 'missing'] as const
const TARGET_FAMILIES = ['keyword', 'productTarget'] as const
const PERSISTED = ['notRequested', 'saved', 'notNeeded', 'failed'] as const
const KINDS = ['semantic', 'data'] as const

const parseCoverage = (raw: unknown, path: string): JevCoverage => {
  const r = rec(raw, path)
  return {
    state: oneOf(r.state, `${path}.state`, COVERAGE_STATES),
    expectedDays: int(r.expectedDays, `${path}.expectedDays`),
    coveredDays: int(r.coveredDays, `${path}.coveredDays`),
    missingDates: strArr(r.missingDates, `${path}.missingDates`),
  }
}

const parseScope = (raw: unknown, path: string) => {
  const r = rec(raw, path)
  return {
    marketId: str(r.marketId, `${path}.marketId`),
    campaignId: str(r.campaignId, `${path}.campaignId`),
    startDate: str(r.startDate, `${path}.startDate`),
    endDate: str(r.endDate, `${path}.endDate`),
    adGroupId: strOrNull(r.adGroupId, `${path}.adGroupId`),
    targetFamily:
      r.targetFamily === null || r.targetFamily === undefined
        ? null
        : oneOf(r.targetFamily, `${path}.targetFamily`, TARGET_FAMILIES),
    targetId: strOrNull(r.targetId, `${path}.targetId`),
  }
}

const parseDecision = (raw: unknown, path: string): JevDecision => {
  const r = rec(raw, path)
  const kind = oneOf(r.kind, `${path}.kind`, KINDS) as JevKind
  const labels: readonly JevLabel[] = kind === 'semantic' ? JEV_SEMANTIC_LABELS : JEV_DATA_LABELS
  const label = r.label === null || r.label === undefined ? null : (str(r.label, `${path}.label`) as JevLabel)
  if (label !== null && !labels.includes(label)) throw new InvalidJev(`${path}.label is not a ${kind} label`)
  const confidence = numOrNull(r.confidence, `${path}.confidence`)
  if (confidence !== null && (confidence < 0 || confidence > 1))
    throw new InvalidJev(`${path}.confidence must be within 0..1`)
  let probabilities: Record<string, number> | null = null
  if (r.probabilities !== null && r.probabilities !== undefined) {
    const values = rec(r.probabilities, `${path}.probabilities`)
    probabilities = {}
    for (const [key, value] of Object.entries(values)) {
      if (!(labels as readonly string[]).includes(key))
        throw new InvalidJev(`${path}.probabilities contains an unknown label`)
      const probability = numOrNull(value, `${path}.probabilities.${key}`)
      if (probability === null || probability < 0 || probability > 1)
        throw new InvalidJev(`${path}.probabilities.${key} must be within 0..1`)
      probabilities[key] = probability
    }
  }
  const usage = r.usage === null || r.usage === undefined ? null : rec(r.usage, `${path}.usage`)
  const status = oneOf(r.status, `${path}.status`, DECISION_STATUSES) as JevDecisionStatus
  // A successful (model or cached) decision must carry its real label, confidence and probability map; a gated one is a
  // code rule with a label and NO confidence; a missing/failed one never carries a label.
  if ((status === 'judged' || status === 'cached') && (label === null || confidence === null || probabilities === null))
    throw new InvalidJev(`${path} successful decision requires a label, confidence and probabilities`)
  if (status === 'gated' && (label === null || confidence !== null))
    throw new InvalidJev(`${path} gated decision has a label and no confidence`)
  if ((status === 'missing' || status === 'failed') && label !== null)
    throw new InvalidJev(`${path} non-answer decision never carries a label`)
  return {
    kind,
    status,
    label,
    confidence,
    probabilities,
    origin: strOrNull(r.origin, `${path}.origin`),
    requestedModel: strOrNull(r.requestedModel, `${path}.requestedModel`),
    returnedModel: strOrNull(r.returnedModel, `${path}.returnedModel`),
    reason: strOrNull(r.reason, `${path}.reason`),
    resultId: strOrNull(r.resultId, `${path}.resultId`),
    judgedAt: strOrNull(r.judgedAt, `${path}.judgedAt`),
    usage: usage === null
      ? null
      : {
          inputTokens: usage.inputTokens === undefined ? null : numOrNull(usage.inputTokens, `${path}.usage.inputTokens`),
          outputTokens: usage.outputTokens === undefined ? null : numOrNull(usage.outputTokens, `${path}.usage.outputTokens`),
        },
    fromCache: bool(r.fromCache, `${path}.fromCache`),
  }
}

const parseWindow = (raw: unknown, path: string): JevWindowEvidence => {
  const r = rec(raw, path)
  let metrics: Record<string, string | null> | null = null
  if (r.metrics !== null && r.metrics !== undefined) {
    const values = rec(r.metrics, `${path}.metrics`)
    metrics = {}
    for (const [key, value] of Object.entries(values)) {
      if (value !== null && typeof value !== 'string')
        throw new InvalidJev(`${path}.metrics.${key} must be a decimal string or null`)
      metrics[key] = value
    }
  }
  return {
    key: oneOf(r.key, `${path}.key`, WINDOW_KEYS) as TermWindowId | 'd60',
    start: str(r.start, `${path}.start`),
    end: str(r.end, `${path}.end`),
    coverage: parseCoverage(r.coverage, `${path}.coverage`),
    state: oneOf(r.state, `${path}.state`, CELL_STATES) as JevCellState,
    currency: strOrNull(r.currency, `${path}.currency`),
    currencyMixed: bool(r.currencyMixed, `${path}.currencyMixed`),
    currencyUnknown: bool(r.currencyUnknown, `${path}.currencyUnknown`),
    rowCount: int(r.rowCount, `${path}.rowCount`),
    metrics,
  }
}

const parseTerm = (raw: unknown, path: string): JevTermResult => {
  const r = rec(raw, path)
  const exclusions = rec(r.exclusions, `${path}.exclusions`)
  const semantic = parseDecision(r.semantic, `${path}.semantic`)
  const data = parseDecision(r.data, `${path}.data`)
  // Each column must answer with its own label space; a swapped column is an invalid response, not a display choice.
  if (semantic.kind !== 'semantic' || data.kind !== 'data')
    throw new InvalidJev(`${path} decision kinds do not match their columns`)
  return {
    term: str(r.term, `${path}.term`),
    termKey: str(r.termKey, `${path}.termKey`),
    windows: arr(r.windows, `${path}.windows`).map((item, index) =>
      parseWindow(item, `${path}.windows[${index}]`)),
    exclusions: {
      otherAsinGroups: int(exclusions.otherAsinGroups, `${path}.exclusions.otherAsinGroups`),
      unknownAsinGroups: int(exclusions.unknownAsinGroups, `${path}.exclusions.unknownAsinGroups`),
    },
    semantic,
    data,
  }
}

const parseAttribution = (raw: unknown, path: string): JevAttribution => {
  const r = rec(raw, path)
  return {
    associatedGroups: int(r.associatedGroups, `${path}.associatedGroups`),
    associatedCampaigns: int(r.associatedCampaigns, `${path}.associatedCampaigns`),
    mixedAsinGroups: int(r.mixedAsinGroups, `${path}.mixedAsinGroups`),
    mixedAsinCampaigns: int(r.mixedAsinCampaigns, `${path}.mixedAsinCampaigns`),
    otherAsinGroups: int(r.otherAsinGroups, `${path}.otherAsinGroups`),
    unknownAsinGroups: int(r.unknownAsinGroups, `${path}.unknownAsinGroups`),
    mixedAsinWarning: bool(r.mixedAsinWarning, `${path}.mixedAsinWarning`),
  }
}

const parseProduct = (raw: unknown, path: string): JevProductEvidence => {
  const r = rec(raw, path)
  const site = rec(r.site, `${path}.site`)
  return {
    asin: str(r.asin, `${path}.asin`),
    titles: arr(r.titles, `${path}.titles`).map((item, index) => {
      const title = rec(item, `${path}.titles[${index}]`)
      return {
        title: str(title.title, `${path}.titles[${index}].title`),
        source: str(title.source, `${path}.titles[${index}].source`),
        date: strOrNull(title.date, `${path}.titles[${index}].date`),
      }
    }),
    site: {
      marketId: str(site.marketId, `${path}.site.marketId`),
      marketName: strOrNull(site.marketName, `${path}.site.marketName`),
      countryCode: strOrNull(site.countryCode, `${path}.site.countryCode`),
      countryKnown: bool(site.countryKnown, `${path}.site.countryKnown`),
    },
  }
}

const parseResponse = (raw: unknown): JevResponse => {
  const r = rec(raw, 'response')
  const model = rec(r.model, 'response.model')
  const asin = rec(r.asin, 'response.asin')
  return {
    scope: parseScope(r.scope, 'response.scope'),
    model: {
      credentialId: str(model.credentialId, 'response.model.credentialId'),
      channel: str(model.channel, 'response.model.channel'),
      model: str(model.model, 'response.model.model'),
      provider: str(model.provider, 'response.model.provider'),
      endpoint: str(model.endpoint, 'response.model.endpoint'),
      requestedModel: str(model.requestedModel, 'response.model.requestedModel'),
    },
    asin: {
      selected: str(asin.selected, 'response.asin.selected'),
      resolution: strOrNull(asin.resolution, 'response.asin.resolution'),
      choices: strArr(asin.choices, 'response.asin.choices'),
      sourceAccount: str(asin.sourceAccount, 'response.asin.sourceAccount'),
      adType: str(asin.adType, 'response.asin.adType'),
    },
    product: parseProduct(r.product, 'response.product'),
    coverageWarnings: strArr(r.coverageWarnings, 'response.coverageWarnings'),
    attribution: parseAttribution(r.attribution, 'response.attribution'),
    windows: arr(r.windows, 'response.windows').map((item, index) => {
      const window = rec(item, `response.windows[${index}]`)
      return {
        key: oneOf(window.key, `response.windows[${index}].key`, WINDOW_KEYS) as TermWindowId | 'd60',
        start: str(window.start, `response.windows[${index}].start`),
        end: str(window.end, `response.windows[${index}].end`),
        coverage: parseCoverage(window.coverage, `response.windows[${index}].coverage`),
      }
    }),
    terms: arr(r.terms, 'response.terms').map((item, index) => parseTerm(item, `response.terms[${index}]`)),
    partial: bool(r.partial, 'response.partial'),
    persisted: oneOf(r.persisted, 'response.persisted', PERSISTED),
    fee: {
      state: str(rec(r.fee, 'response.fee').state, 'response.fee.state'),
      charged: str(rec(r.fee, 'response.fee').charged, 'response.fee.charged'),
      note: strOrNull(rec(r.fee, 'response.fee').note, 'response.fee.note'),
    },
    warnings: strArr(r.warnings, 'response.warnings'),
    failedCodes: arr(r.failedCodes, 'response.failedCodes').map((item, index) => {
      const failure = rec(item, `response.failedCodes[${index}]`)
      return {
        term: str(failure.term, `response.failedCodes[${index}].term`),
        kind: oneOf(failure.kind, `response.failedCodes[${index}].kind`, KINDS) as JevKind,
        code: str(failure.code, `response.failedCodes[${index}].code`),
      }
    }),
  }
}

const parseOptions = (raw: unknown): JevOptions => {
  const r = rec(raw, 'options')
  const asin = rec(r.asin, 'options.asin')
  const source = rec(r.source, 'options.source')
  return {
    available: bool(r.available, 'options.available'),
    jevStatus: str(r.jevStatus, 'options.jevStatus'),
    settingsPath: str(r.settingsPath, 'options.settingsPath'),
    scope: parseScope(r.scope, 'options.scope'),
    timezone: str(r.timezone, 'options.timezone'),
    anchorDate: str(r.anchorDate, 'options.anchorDate'),
    maxTermsPerRequest: int(r.maxTermsPerRequest, 'options.maxTermsPerRequest'),
    windows: arr(r.windows, 'options.windows').map((item, index) => {
      const window = rec(item, `options.windows[${index}]`)
      return {
        key: oneOf(window.key, `options.windows[${index}].key`, WINDOW_KEYS) as TermWindowId | 'd60',
        start: str(window.start, `options.windows[${index}].start`),
        end: str(window.end, `options.windows[${index}].end`),
      }
    }),
    source: {
      sourceAccount: str(source.sourceAccount, 'options.source.sourceAccount'),
      adType: str(source.adType, 'options.source.adType'),
    },
    asin: {
      state: str(asin.state, 'options.asin.state'),
      resolution: strOrNull(asin.resolution, 'options.asin.resolution'),
      selectedAsin: strOrNull(asin.selectedAsin, 'options.asin.selectedAsin'),
      choices: strArr(asin.choices, 'options.asin.choices'),
      reason: strOrNull(asin.reason, 'options.asin.reason'),
    },
    models: arr(r.models, 'options.models').map((item, index): JevModelOption => {
      const model = rec(item, `options.models[${index}]`)
      return {
        credentialId: str(model.credentialId, `options.models[${index}].credentialId`),
        channel: str(model.channel, `options.models[${index}].channel`),
        model: str(model.model, `options.models[${index}].model`),
        provider: oneOf(model.provider, `options.models[${index}].provider`, ['typesafe', 'emrank'] as const),
        endpoint: str(model.endpoint, `options.models[${index}].endpoint`),
        priority: int(model.priority, `options.models[${index}].priority`),
        selectedByDefault: bool(model.selectedByDefault, `options.models[${index}].selectedByDefault`),
      }
    }),
    unsupported: arr(r.unsupported, 'options.unsupported').map((item, index) => {
      const entry = rec(item, `options.unsupported[${index}]`)
      return {
        credentialId: str(entry.credentialId, `options.unsupported[${index}].credentialId`),
        channel: str(entry.channel, `options.unsupported[${index}].channel`),
        model: str(entry.model, `options.unsupported[${index}].model`),
        reason: strOrNull(entry.reason, `options.unsupported[${index}].reason`),
        reasonText: strOrNull(entry.reasonText, `options.unsupported[${index}].reasonText`),
      }
    }),
    warnings: strArr(r.warnings, 'options.warnings'),
  }
}

const scopeQuery = (request: JevJudgeRequest): QueryParams => ({
  marketId: request.address.marketId,
  campaignId: request.address.campaignId,
  startDate: request.address.startDate,
  endDate: request.address.endDate,
  adGroupId: request.adGroupId,
  targetFamily: request.targetFamily,
  targetId: request.targetId,
  asin: request.asin,
  credentialId: request.credentialId,
})

const normalizeAsin = (value: string | null): string | null =>
  value === null ? null : value.trim().toUpperCase()

/** The echoed scope must be exactly the requested one; another scope would be displayed as this page's result. */
const assertScopeEcho = (request: JevJudgeRequest, echo: JevScopeEcho, path: string): void => {
  const same =
    echo.marketId === request.address.marketId &&
    echo.campaignId === request.address.campaignId &&
    echo.startDate === request.address.startDate &&
    echo.endDate === request.address.endDate &&
    (echo.adGroupId ?? null) === (request.adGroupId ?? null) &&
    (echo.targetFamily ?? null) === (request.targetFamily ?? null) &&
    (echo.targetId ?? null) === (request.targetId ?? null)
  if (!same) throw new InvalidJev(`${path} does not echo the requested scope`)
}

/**
 * A response may only be accepted for the EXACT request that produced it: same scope, same ASIN, same credential and
 * the exact requested term set (no duplicate, extra or missing spelling). Anything else is an invalid response and is
 * never merged into the page's results.
 */
const assertResponseIdentity = (request: JevJudgeRequest, response: JevResponse): void => {
  assertScopeEcho(request, response.scope, 'response.scope')
  if (normalizeAsin(response.asin.selected) !== normalizeAsin(request.asin))
    throw new InvalidJev('response.asin.selected does not match the requested ASIN')
  if (request.credentialId === null || response.model.credentialId !== request.credentialId)
    throw new InvalidJev('response.model.credentialId does not match the requested credential')
  const requested = [...request.terms]
  const returned = response.terms.map((term) => term.term)
  if (returned.length !== requested.length || new Set(returned).size !== returned.length ||
      returned.some((term) => !requested.includes(term)))
    throw new InvalidJev('response.terms do not exactly match the requested spellings')
}

const parseJevResponse = (request: JevJudgeRequest) => (raw: unknown): JevResponse => {
  const response = parseResponse(raw)
  assertResponseIdentity(request, response)
  return response
}

const parseJevOptions = (request: JevJudgeRequest) => (raw: unknown): JevOptions => {
  const options = parseOptions(raw)
  assertScopeEcho(request, options.scope, 'options.scope')
  return options
}

/** Read-only scope/ASIN/enabled+supported JEV provider choices. Never contacts a provider. */
export function fetchJevOptions(request: JevJudgeRequest, signal: AbortSignal): Promise<JevOptions> {
  return getJson(endpoints.ads.jevOptions, { query: scopeQuery(request), signal }, parseJevOptions(request))
}

/** Read-only current evidence + cached decisions (one call per bounded batch). Never contacts a provider. */
export function lookupJevJudgements(request: JevJudgeRequest, signal: AbortSignal): Promise<JevResponse> {
  if (request.terms.length === 0) throw new ApiError('invalid', 'At least one term is required')
  return getJson(
    endpoints.ads.jevLookup,
    { query: { ...scopeQuery(request), terms: request.terms }, signal, timeoutMs: JUDGE_TIMEOUT_MS },
    parseJevResponse(request),
  )
}

/** Explicit judgement: each enabled configuration gets at most one call per missing column, in saved order. */
export const JUDGE_TIMEOUT_MS = 120_000

export function judgeJevTerms(request: JevJudgeRequest, signal: AbortSignal, candidateCount = 1): Promise<JevResponse> {
  if (request.terms.length === 0) throw new ApiError('invalid', 'At least one term is required')
  return postJson(
    endpoints.ads.jevJudge,
    { body: { ...scopeQuery(request), terms: request.terms }, signal, timeoutMs: JUDGE_TIMEOUT_MS * candidateCount },
    parseJevResponse(request),
  )
}

/** Batch exact spellings at the backend limit; order and identity are preserved, nothing is dropped silently. */
export function jevBatches(terms: string[], maxPerRequest: number): string[][] {
  const unique = [...new Set(terms.map((term) => term.trim()).filter((term) => term.length > 0))]
  const size = Math.max(1, Math.min(50, Math.floor(maxPerRequest) || 10))
  const batches: string[][] = []
  for (let index = 0; index < unique.length; index += size) batches.push(unique.slice(index, index + size))
  return batches
}

export const JEV_LABELS: { semantic: readonly JevSemanticLabel[]; data: readonly JevDataLabel[] } = {
  semantic: JEV_SEMANTIC_LABELS,
  data: JEV_DATA_LABELS,
}
