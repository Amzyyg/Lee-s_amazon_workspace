// Top100 API adapter (backend/Modules/Top100Queries.cs). The contract below mirrors the real DTO helpers; nothing is mocked.
// Isolation: every scoped payload is checked against the project + site that was requested (a foreign payload is an
// 'invalid' error and is never rendered). Reads are local only; only `refreshTop100` and `stopTop100Run` reach the scheduler.
// Null semantics: a nullable product field is "unknown" and is never defaulted (zero is preserved as 0, A+/video unknown
// stays null instead of false).
import { endpoints } from './endpoints'
import { deleteJson, getJson, postJson, putJson } from './http'
import { SITE_CODES, isoDate } from './operations'
import {
  ValidationError,
  arr,
  bool,
  int,
  intOrNull,
  nullable,
  oneOf,
  rec,
  str,
  strArr,
  strOrNull,
  type Parser,
} from './validate'
import type {
  DispatchBlock,
  RunChannel,
  ScopeRef,
  SiteCode,
  Top100Completeness,
  Top100Config,
  Top100ConfigWrite,
  Top100ConfirmationState,
  Top100Product,
  Top100Run,
  Top100RunState,
  Top100Snapshot,
  Top100SnapshotDetail,
  Top100SnapshotPage,
  Top100SnapshotQuery,
} from '../types/operations'

export const TOP100_PROVIDER_IDS = ['sellersprite', 'sorftime-legacy'] as const
const RUN_STATES: readonly Top100RunState[] = ['pending', 'processing', 'completed', 'failed', 'stopped']
const CHANNELS: readonly RunChannel[] = ['manual', 'schedule']
const COMPLETENESS: readonly Top100Completeness[] = ['complete', 'partial']
const CONFIRMATION: readonly Top100ConfirmationState[] = ['confirmed', 'unconfirmed']

/** Client timeout of the refresh dispatch; a timeout never means the server refused or failed. */
export const TOP100_DISPATCH_TIMEOUT_MS = 20_000

const site: Parser<SiteCode> = (raw, path) => oneOf(raw, path, SITE_CODES)

function sameScope(path: string, expected: ScopeRef, projectId: string, siteCode: SiteCode): void {
  if (projectId !== expected.projectId) throw new ValidationError(`${path}.projectId`, `project ${expected.projectId}`)
  if (siteCode !== expected.siteCode) throw new ValidationError(`${path}.siteCode`, `site ${expected.siteCode}`)
}

/** Nullable ISO date (yyyy-MM-dd) used by listed-at / business-date fields. */
function isoDateOrNull(value: unknown, path: string): string | null {
  return value === null || value === undefined ? null : isoDate(value, path)
}

/** Optional numeric string/decimal (price, rating): kept as the exact text the server sent; null = unknown. */
function decimalTextOrNull(value: unknown, path: string): string | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  const text = str(value, path)
  if (!/^-?\d+(\.\d+)?$/.test(text)) throw new ValidationError(path, 'decimal string')
  return text
}

/** New contract field: absent (older backend) or null = unknown; a stated value must be a non-negative integral decimal string. */
function unitsTextOrNull(value: unknown, path: string): string | null {
  if (value === null || value === undefined) return null
  const text = str(value, path)
  if (!/^\d+$/.test(text)) throw new ValidationError(path, 'non-negative integer string')
  return text
}

/** New contract field: absent or null = unknown; a stated parent must be 10 uppercase alphanumerics. */
function parentAsinOrNull(value: unknown, path: string): string | null {
  if (value === null || value === undefined) return null
  const text = str(value, path)
  if (!/^[A-Z0-9]{10}$/.test(text)) throw new ValidationError(path, '10 uppercase alphanumerics')
  return text
}

/** Nullable boolean: only a stated true/false is a value; null/absent = unknown (never coerced to false). */
function boolOrNull(value: unknown, path: string): boolean | null {
  return value === null || value === undefined ? null : bool(value, path)
}

const parseBlock: Parser<DispatchBlock> = (raw, path) => {
  const r = rec(raw, path)
  return { blockCode: str(r.blockCode, `${path}.blockCode`), unavailableReason: strOrNull(r.unavailableReason, `${path}.unavailableReason`) }
}

export function parseTop100Run(raw: unknown, path: string, expected: ScopeRef): Top100Run {
  const r = rec(raw, path)
  const projectId = str(r.projectId, `${path}.projectId`)
  const siteCode = site(r.siteCode, `${path}.siteCode`)
  sameScope(path, expected, projectId, siteCode)
  return {
    runId: str(r.runId, `${path}.runId`),
    projectId,
    siteCode,
    channel: oneOf(r.channel, `${path}.channel`, CHANNELS),
    providerId: strOrNull(r.providerId, `${path}.providerId`),
    interfaceId: strOrNull(r.interfaceId, `${path}.interfaceId`),
    categoryConfigId: strOrNull(r.categoryConfigId, `${path}.categoryConfigId`),
    categoryLabel: strOrNull(r.categoryLabel, `${path}.categoryLabel`),
    categoryNodeId: strOrNull(r.categoryNodeId, `${path}.categoryNodeId`),
    categoryPath: strOrNull(r.categoryPath, `${path}.categoryPath`),
    state: oneOf(r.state, `${path}.state`, RUN_STATES),
    requestedAt: str(r.requestedAt, `${path}.requestedAt`),
    startedAt: strOrNull(r.startedAt, `${path}.startedAt`),
    finishedAt: strOrNull(r.finishedAt, `${path}.finishedAt`),
    progress: strOrNull(r.progress, `${path}.progress`),
    businessDate: isoDateOrNull(r.businessDate, `${path}.businessDate`),
    snapshotId: strOrNull(r.snapshotId, `${path}.snapshotId`),
    stopRequestedAt: strOrNull(r.stopRequestedAt, `${path}.stopRequestedAt`),
    errorCode: strOrNull(r.errorCode, `${path}.errorCode`),
    errorMessage: strOrNull(r.errorMessage, `${path}.errorMessage`),
    notes: r.notes === undefined || r.notes === null ? [] : strArr(r.notes, `${path}.notes`),
  }
}

/** Common snapshot fields after the list/detail naming differences have been resolved by the callers. */
interface SnapshotFields {
  snapshotId: unknown
  projectId: unknown
  siteCode: unknown
  businessDate: unknown
  configId: unknown
  categoryLabel: unknown
  categoryNodeId: unknown
  categoryPath: unknown
  providerId: unknown
  providerName: unknown
  interfaceId: unknown
  rankKind: unknown
  expectedCount: unknown
  productCount: unknown
  pageCount: unknown
  collectedAt: unknown
  publishedAt: unknown
  runId: unknown
  completeness: unknown
}

function buildSnapshot(f: SnapshotFields, path: string, expected: ScopeRef): Top100Snapshot {
  const projectId = str(f.projectId, `${path}.projectId`)
  const siteCode = site(f.siteCode, `${path}.siteCode`)
  sameScope(path, expected, projectId, siteCode)
  return {
    snapshotId: str(f.snapshotId, `${path}.snapshotId`),
    projectId,
    siteCode,
    businessDate: isoDate(f.businessDate, `${path}.businessDate`),
    configId: str(f.configId, `${path}.configId`),
    categoryLabel: str(f.categoryLabel, `${path}.categoryLabelAtCollection`),
    categoryNodeId: str(f.categoryNodeId, `${path}.categoryNodeId`),
    categoryPath: strOrNull(f.categoryPath, `${path}.categoryPath`),
    providerId: str(f.providerId, `${path}.providerId`),
    providerName: strOrNull(f.providerName, `${path}.providerName`),
    interfaceId: str(f.interfaceId, `${path}.interfaceId`),
    rankKind: str(f.rankKind, `${path}.rankKind`),
    expectedCount: int(f.expectedCount, `${path}.expectedCount`),
    productCount: int(f.productCount, `${path}.productCount`),
    pageCount: int(f.pageCount, `${path}.pageCount`),
    collectedAt: strOrNull(f.collectedAt, `${path}.collectedAt`),
    publishedAt: strOrNull(f.publishedAt, `${path}.publishedAt`),
    runId: str(f.runId, `${path}.runId`),
    completeness: oneOf(f.completeness, `${path}.completeness`, COMPLETENESS),
  }
}

/** LIST / lastSnapshot shape (SnapshotDto): categoryConfigId, categoryLabelAtCollection, categoryNodeIdAtCollection... */
export function parseTop100ListSnapshot(raw: unknown, path: string, expected: ScopeRef): Top100Snapshot {
  const r = rec(raw, path)
  return buildSnapshot(
    {
      snapshotId: r.snapshotId,
      projectId: r.projectId,
      siteCode: r.siteCode,
      businessDate: r.businessDate,
      configId: r.categoryConfigId,
      categoryLabel: r.categoryLabelAtCollection,
      categoryNodeId: r.categoryNodeIdAtCollection,
      categoryPath: r.categoryPathAtCollection,
      providerId: r.providerId,
      providerName: r.providerName,
      interfaceId: r.interfaceId,
      rankKind: r.rankKind,
      expectedCount: r.expectedCount,
      productCount: r.productCount,
      pageCount: r.pageCount,
      collectedAt: r.collectedAt,
      publishedAt: r.publishedAt,
      runId: r.runId,
      completeness: r.completeness,
    },
    path,
    expected,
  )
}

/** Integer-or-null for rank-like fields: zero is a real value, null is unknown. */
const rankOrNull = (value: unknown, path: string): number | null => intOrNull(value, path)

export const parseTop100Product: Parser<Top100Product> = (raw, path) => {
  const r = rec(raw, path)
  const asinUrl = strOrNull(r.asinUrl, `${path}.asinUrl`)
  return {
    position: int(r.position, `${path}.position`),
    rank: rankOrNull(r.rank, `${path}.rank`),
    majorCategoryRank: rankOrNull(r.majorCategoryRank, `${path}.majorCategoryRank`),
    minorCategoryRank: rankOrNull(r.minorCategoryRank, `${path}.minorCategoryRank`),
    minorCategoryName: strOrNull(r.minorCategoryName, `${path}.minorCategoryName`),
    imageUrl: safeHttpsUrl(strOrNull(r.imageUrl, `${path}.imageUrl`)),
    asin: strOrNull(r.asin, `${path}.asin`),
    // Only a backend-derived https Amazon link is ever rendered as a link; anything else is dropped to "no link".
    asinUrl: safeAmazonUrl(asinUrl),
    brand: strOrNull(r.brand, `${path}.brand`),
    price: decimalTextOrNull(r.price, `${path}.price`),
    currency: strOrNull(r.currency, `${path}.currency`),
    rating: decimalTextOrNull(r.rating, `${path}.rating`),
    reviewCount: intOrNull(r.reviewCount, `${path}.reviewCount`),
    listedAt: isoDateOrNull(r.listedAt, `${path}.listedAt`),
    listingDays: intOrNull(r.listingDays, `${path}.listingDays`),
    fulfillment: strOrNull(r.fulfillment, `${path}.fulfillment`),
    hasAPlus: boolOrNull(r.hasAPlus, `${path}.hasAPlus`),
    hasVideo: boolOrNull(r.hasVideo, `${path}.hasVideo`),
    parentAsin: parentAsinOrNull(r.parentAsin, `${path}.parentAsin`),
    parentMonthlySales: unitsTextOrNull(r.parentMonthlySales, `${path}.parentMonthlySales`),
    childSales30d: unitsTextOrNull(r.childSales30d, `${path}.childSales30d`),
  }
}

const AMAZON_HOSTS: readonly string[] = ['www.amazon.co.uk', 'www.amazon.de', 'www.amazon.fr', 'www.amazon.it', 'www.amazon.es']

/** The only accepted product link: https on a fixed Amazon site host with a /dp/<ASIN> path. Anything else is dropped. */
export function safeAmazonUrl(value: string | null): string | null {
  if (value === null) return null
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || !AMAZON_HOSTS.includes(url.hostname)) return null
    if (url.username || url.password || url.search || url.hash || url.port) return null
    return /^\/dp\/[A-Za-z0-9]{10}$/.test(url.pathname) ? url.toString() : null
  } catch {
    return null
  }
}

/** Product images are rendered only from https URLs; http/data/javascript URLs are dropped. */
export function safeHttpsUrl(value: string | null): string | null {
  if (value === null) return null
  try {
    return new URL(value).protocol === 'https:' ? value : null
  } catch {
    return null
  }
}

/** DETAIL shape: PascalCase-in-code names serialise camelCase; provenance is configId / categoryLabelAtCollection / categoryNodeId. */
export function parseTop100Detail(raw: unknown, expectedSnapshotId: string, expected: ScopeRef): Top100SnapshotDetail {
  const r = rec(rec(raw, 'body').snapshot, 'snapshot')
  const base = buildSnapshot(
    {
      snapshotId: r.snapshotId,
      projectId: r.projectId,
      siteCode: r.siteCode,
      businessDate: r.businessDate,
      configId: r.configId,
      categoryLabel: r.categoryLabelAtCollection,
      categoryNodeId: r.categoryNodeId,
      categoryPath: r.categoryPath,
      providerId: r.providerId,
      providerName: r.providerName,
      interfaceId: r.interfaceId,
      rankKind: r.rankKind,
      expectedCount: r.expectedCount,
      productCount: r.productCount,
      pageCount: r.pageCount,
      collectedAt: r.collectedAt,
      publishedAt: r.publishedAt,
      runId: r.runId,
      completeness: r.completeness,
    },
    'snapshot',
    expected,
  )
  if (base.snapshotId !== expectedSnapshotId) throw new ValidationError('snapshot.snapshotId', expectedSnapshotId)
  return { ...base, currency: str(r.currency, 'snapshot.currency'), products: arr(r.products, 'snapshot.products', parseTop100Product) }
}

export function parseTop100Config(raw: unknown, expected: ScopeRef): Top100Config | null {
  const body = rec(raw, 'body')
  if (body.config === null || body.config === undefined) return null
  const r = rec(body.config, 'config')
  const projectId = str(r.projectId, 'config.projectId')
  const siteCode = site(r.siteCode, 'config.siteCode')
  sameScope('config', expected, projectId, siteCode)
  const confirmation = rec(r.categoryConfirmation, 'config.categoryConfirmation')
  return {
    configId: str(r.configId, 'config.configId'),
    projectId,
    siteCode,
    label: str(r.label, 'config.label'),
    providerId: str(r.providerId, 'config.providerId'),
    providerName: strOrNull(r.providerName, 'config.providerName'),
    interfaceId: strOrNull(r.interfaceId, 'config.interfaceId'),
    categoryNodeId: str(r.categoryNodeId, 'config.categoryNodeId'),
    categoryPath: strOrNull(r.categoryPath, 'config.categoryPath'),
    categoryIdentity: strOrNull(r.categoryIdentity, 'config.categoryIdentity'),
    enabled: bool(r.enabled, 'config.enabled'),
    state: str(r.state, 'config.state'),
    createdAt: str(r.createdAt, 'config.createdAt'),
    updatedAt: str(r.updatedAt, 'config.updatedAt'),
    openRun: nullable(r.openRun, 'config.openRun', (v, p) => parseTop100Run(v, p, expected)),
    lastRun: nullable(r.lastRun, 'config.lastRun', (v, p) => parseTop100Run(v, p, expected)),
    lastSnapshot: nullable(r.lastSnapshot, 'config.lastSnapshot', (v, p) => parseTop100ListSnapshot(v, p, expected)),
    dispatchBlock: nullable(r.dispatchBlock, 'config.dispatchBlock', parseBlock),
    categoryConfirmation: {
      state: oneOf(confirmation.state, 'config.categoryConfirmation.state', CONFIRMATION),
      unavailableReason: strOrNull(confirmation.unavailableReason, 'config.categoryConfirmation.unavailableReason'),
    },
    dataLayer: oneOf(r.dataLayer, 'config.dataLayer', ['installed', 'unavailable'] as const),
    businessDate: isoDate(r.businessDate, 'config.businessDate'),
    asOf: strOrNull(r.asOf, 'config.asOf'),
  }
}

export function parseTop100Page(raw: unknown, query: Top100SnapshotQuery): Top100SnapshotPage {
  const r = rec(raw, 'snapshots')
  const echo = rec(r.queryEcho, 'snapshots.queryEcho')
  if (echo.projectId !== query.projectId) throw new ValidationError('snapshots.queryEcho.projectId', `project ${query.projectId}`)
  if (echo.siteCode !== query.siteCode) throw new ValidationError('snapshots.queryEcho.siteCode', `site ${query.siteCode}`)
  const scope: ScopeRef = { projectId: query.projectId, siteCode: query.siteCode }
  return {
    snapshots: arr(r.snapshots, 'snapshots.snapshots', (v, p) => parseTop100ListSnapshot(v, p, scope)),
    limit: int(r.limit, 'snapshots.limit'),
    offset: int(r.offset, 'snapshots.offset'),
    hasMore: bool(r.hasMore, 'snapshots.hasMore'),
    businessDate: isoDate(r.businessDate, 'snapshots.businessDate'),
    asOf: strOrNull(r.asOf, 'snapshots.asOf'),
  }
}

// ---- Reads (local API only; never a provider, scheduler or Qinglong call) ----

export function fetchTop100Config(scope: ScopeRef, signal: AbortSignal): Promise<Top100Config | null> {
  return getJson(endpoints.top100.config(scope.projectId, scope.siteCode), { signal }, (raw) => parseTop100Config(raw, scope))
}

/** Exactly one of `date` or `from`+`to` is sent; with neither the server reads TODAY (Shanghai business date). */
export function fetchTop100Snapshots(query: Top100SnapshotQuery, signal: AbortSignal): Promise<Top100SnapshotPage> {
  const ranged = query.date === null && query.from !== null && query.to !== null
  return getJson(
    endpoints.top100.snapshots,
    {
      signal,
      query: {
        projectId: query.projectId,
        siteCode: query.siteCode,
        date: ranged ? null : query.date,
        from: ranged ? query.from : null,
        to: ranged ? query.to : null,
        categoryConfigId: query.categoryConfigId,
        providerId: query.providerId,
        limit: query.limit,
        offset: query.offset,
      },
    },
    (raw) => parseTop100Page(raw, query),
  )
}

export function fetchTop100Snapshot(scope: ScopeRef, snapshotId: string, signal: AbortSignal): Promise<Top100SnapshotDetail> {
  return getJson(endpoints.top100.snapshot(snapshotId), { signal }, (raw) => parseTop100Detail(raw, snapshotId, scope))
}

// ---- Writes (explicit user actions only; never retried automatically) ----

/** Save (create/update/pause/resume) the single configuration of the scope. Pause = same config with enabled:false. */
export function saveTop100Config(scope: ScopeRef, input: Top100ConfigWrite, signal: AbortSignal): Promise<Top100Config> {
  const body = {
    label: input.label,
    providerId: input.providerId,
    categoryNodeId: input.categoryNodeId,
    categoryPath: input.categoryPath,
    enabled: input.enabled,
  }
  return putJson(endpoints.top100.config(scope.projectId, scope.siteCode), { signal, body }, (raw) => {
    const config = parseTop100Config(raw, scope)
    if (!config) throw new ValidationError('config', 'a saved configuration')
    return config
  })
}

export function deleteTop100Config(scope: ScopeRef, signal: AbortSignal): Promise<true> {
  return deleteJson(endpoints.top100.config(scope.projectId, scope.siteCode), { signal }, (raw) => {
    if (rec(raw, 'body').removed !== true) throw new ValidationError('body.removed', 'true')
    return true as const
  })
}

/** Manual refresh of exactly one project + site; a timeout is followed by a re-read, never a resubmit. */
export function refreshTop100(scope: ScopeRef, signal: AbortSignal): Promise<Top100Run> {
  const body = { projectId: scope.projectId, siteCode: scope.siteCode }
  return postJson(endpoints.top100.refresh, { signal, body, timeoutMs: TOP100_DISPATCH_TIMEOUT_MS }, (raw) =>
    parseTop100Run(rec(raw, 'body').run, 'run', scope),
  )
}

/** Cooperative stop of exactly one run; it never pauses the schedule (that is a config save with enabled:false). */
export function stopTop100Run(scope: ScopeRef, runId: string, signal: AbortSignal): Promise<Top100Run> {
  return postJson(endpoints.top100.stopRun(runId), { signal, body: {} }, (raw) => {
    const run = parseTop100Run(rec(raw, 'body').run, 'run', scope)
    if (run.runId !== runId) throw new ValidationError('run.runId', runId)
    return run
  })
}
