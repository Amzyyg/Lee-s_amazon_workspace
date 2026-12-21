// FBA inventory adapter (server seam: FbaInventoryQueries.cs). Read-only list / row / options.
import { endpoints } from './endpoints'
import { getJson, postJson } from './http'
import {
  arr,
  bool,
  decOrNull,
  echoMatching,
  int,
  oneOf,
  parseItemEnvelope,
  parseListEnvelope,
  parseOption,
  parseOptionSet,
  rec,
  str,
  strArr,
  strOrNull,
  ValidationError,
  type Parser,
} from './validate'
import type { Capability, OptionSet } from '../types/common'
import type {
  FbaCategoryOption,
  FbaCategorySet,
  FbaCurrentRow,
  FbaDailyRow,
  FbaDateLimits,
  FbaListResponse,
  FbaMode,
  FbaModeOptions,
  FbaMovementRow,
  FbaOptions,
  FbaQueryBody,
  FbaRow,
  FbaRowRequest,
  FbaRowResponse,
  FbaScopedCurrentOptions,
} from '../types/inventory'

/** `categoryMatched` is current-mode only; a missing value stays missing rather than becoming false. */
function boolOrNull(value: unknown, path: string): boolean | null {
  if (value === null || value === undefined) return null
  return bool(value, path)
}

function optionSetAt(r: Record<string, unknown>, key: string, path: string): OptionSet | undefined {
  return r[key] === undefined ? undefined : parseOptionSet(r[key], `${path}.${key}`)
}

export const parseCurrentRow: Parser<FbaCurrentRow> = (raw, path) => {
  const r = rec(raw, path)
  const identity = rec(r.identity, `${path}.identity`)
  const quantities = rec(r.quantities, `${path}.quantities`)
  const i = (key: string) => strOrNull(identity[key], `${path}.identity.${key}`)
  const q = (key: string) => decOrNull(quantities[key], `${path}.quantities.${key}`)
  return {
    mode: 'current',
    rowKey: str(r.rowKey, `${path}.rowKey`),
    batchId: str(r.batchId, `${path}.batchId`),
    identity: {
      sourceAccount: i('sourceAccount'),
      warehouseId: i('warehouseId'),
      warehouseName: i('warehouseName'),
      region: i('region'),
      sku: i('sku'),
      msku: i('msku'),
      asin: i('asin'),
      fnsku: i('fnsku'),
      productId: i('productId'),
      productName: i('productName'),
      imageUrl: i('imageUrl'),
      brandName: i('brandName'),
      categoryCode: i('categoryCode'),
      categoryName: i('categoryName'),
      categoryMatched: boolOrNull(identity.categoryMatched, `${path}.identity.categoryMatched`),
      categoryState: i('categoryState'),
      ownerId: i('ownerId'),
      ownerName: i('ownerName'),
      productState: i('productState'),
      unit: i('unit'),
    },
    quantities: {
      available: q('available'),
      inbound: q('inbound'),
      reserved: q('reserved'),
      fcTransfer: q('fcTransfer'),
      erpAwaitingOut: q('erpAwaitingOut'),
      erpAwaitingShipment: q('erpAwaitingShipment'),
      onHand: q('onHand'),
      unsellable: q('unsellable'),
      erpInboundShipped: q('erpInboundShipped'),
      erpInboundReceiving: q('erpInboundReceiving'),
      fcProcessing: q('fcProcessing'),
      customerOrders: q('customerOrders'),
      goodAvailable: q('goodAvailable'),
      age0To30: q('age0To30'),
      age31To60: q('age31To60'),
      age61To90: q('age61To90'),
      age91To180: q('age91To180'),
      ageOver180: q('ageOver180'),
    },
    sourceCreatedAt: strOrNull(r.sourceCreatedAt, `${path}.sourceCreatedAt`),
    sourceUpdatedAt: strOrNull(r.sourceUpdatedAt, `${path}.sourceUpdatedAt`),
    snapshotPublishedAt: strOrNull(r.snapshotPublishedAt, `${path}.snapshotPublishedAt`),
  }
}

interface LedgerIdentityParts {
  identity: FbaDailyRow['identity']
}

function parseLedgerIdentity(raw: unknown, path: string): LedgerIdentityParts {
  const identity = rec(raw, path)
  const i = (key: string) => strOrNull(identity[key], `${path}.${key}`)
  return {
    identity: {
      sourceAccount: i('sourceAccount'),
      warehouseId: i('warehouseId'),
      warehouseName: i('warehouseName'),
      country: i('country'),
      sku: i('sku'),
      msku: i('msku'),
      asin: i('asin'),
      fnsku: i('fnsku'),
      productName: i('productName'),
      sourceMsku: i('sourceMsku'),
      disposition: i('disposition'),
    },
  }
}

export const parseDailyRow: Parser<FbaDailyRow> = (raw, path) => {
  const r = rec(raw, path)
  const quantities = rec(r.quantities, `${path}.quantities`)
  const q = (key: string) => decOrNull(quantities[key], `${path}.quantities.${key}`)
  return {
    mode: 'daily',
    rowKey: str(r.rowKey, `${path}.rowKey`),
    batchId: str(r.batchId, `${path}.batchId`),
    ...parseLedgerIdentity(r.identity, `${path}.identity`),
    quantities: {
      startingBalance: q('startingBalance'),
      endingBalance: q('endingBalance'),
      receipts: q('receipts'),
      customerShipments: q('customerShipments'),
      customerReturns: q('customerReturns'),
      vendorReturns: q('vendorReturns'),
      warehouseTransfers: q('warehouseTransfers'),
      found: q('found'),
      lost: q('lost'),
      damaged: q('damaged'),
      disposed: q('disposed'),
      otherEvents: q('otherEvents'),
      unknownEvents: q('unknownEvents'),
      inTransitBetweenWarehouses: q('inTransitBetweenWarehouses'),
    },
    reportDate: str(r.reportDate, `${path}.reportDate`),
    sourceCreatedAt: strOrNull(r.sourceCreatedAt, `${path}.sourceCreatedAt`),
    sourceUpdatedAt: strOrNull(r.sourceUpdatedAt, `${path}.sourceUpdatedAt`),
  }
}

export const parseMovementRow: Parser<FbaMovementRow> = (raw, path) => {
  const r = rec(raw, path)
  const quantities = rec(r.quantities, `${path}.quantities`)
  const q = (key: string) => decOrNull(quantities[key], `${path}.quantities.${key}`)
  return {
    mode: 'movements',
    rowKey: str(r.rowKey, `${path}.rowKey`),
    batchId: str(r.batchId, `${path}.batchId`),
    ...parseLedgerIdentity(r.identity, `${path}.identity`),
    quantities: {
      quantity: q('quantity'),
      reconciledQuantity: q('reconciledQuantity'),
      unreconciledQuantity: q('unreconciledQuantity'),
    },
    reportDate: str(r.reportDate, `${path}.reportDate`),
    eventType: str(r.eventType, `${path}.eventType`),
    reason: strOrNull(r.reason, `${path}.reason`),
    referenceId: strOrNull(r.referenceId, `${path}.referenceId`),
    fulfillmentCenter: strOrNull(r.fulfillmentCenter, `${path}.fulfillmentCenter`),
    sourceCreatedAt: strOrNull(r.sourceCreatedAt, `${path}.sourceCreatedAt`),
    sourceUpdatedAt: strOrNull(r.sourceUpdatedAt, `${path}.sourceUpdatedAt`),
  }
}

const parseCategoryOption: Parser<FbaCategoryOption> = (raw, path) => {
  const option = parseOption(raw, path)
  const r = rec(raw, path)
  return { ...option, parentCode: strOrNull(r.parentCode, `${path}.parentCode`), state: strOrNull(r.state, `${path}.state`) }
}

const parseCategorySet: Parser<FbaCategorySet> = (raw, path) => {
  const r = rec(raw, path)
  return {
    state: str(r.state, `${path}.state`) === 'available' ? 'available' : 'unavailable',
    options: r.options === undefined ? [] : arr(r.options, `${path}.options`, parseCategoryOption),
    unavailableReason: strOrNull(r.unavailableReason, `${path}.unavailableReason`),
  }
}

const parseCapability: Parser<Capability> = (raw, path) => {
  const r = rec(raw, path)
  return {
    key: str(r.key, `${path}.key`),
    available: bool(r.available, `${path}.available`),
    unavailableReason: strOrNull(r.unavailableReason, `${path}.unavailableReason`),
  }
}

function parseModeOptions(raw: unknown, path: string): FbaModeOptions {
  const r = rec(raw, path)
  return {
    asOf: strOrNull(r.asOf, `${path}.asOf`),
    regions: optionSetAt(r, 'regions', path),
    countries: optionSetAt(r, 'countries', path),
    warehouses: parseOptionSet(r.warehouses, `${path}.warehouses`),
    owners: optionSetAt(r, 'owners', path),
    dispositions: optionSetAt(r, 'dispositions', path),
    eventTypes: optionSetAt(r, 'eventTypes', path),
    categories: r.categories === undefined ? undefined : parseCategorySet(r.categories, `${path}.categories`),
    columns: strArr(r.columns, `${path}.columns`),
    sortableFields: r.sortableFields === undefined ? [] : strArr(r.sortableFields, `${path}.sortableFields`),
    capabilities: r.capabilities === undefined ? [] : arr(r.capabilities, `${path}.capabilities`, parseCapability),
  }
}

function parseDateLimits(raw: unknown, path: string): FbaDateLimits {
  const r = rec(raw, path)
  return {
    maxSpanDays: int(r.maxSpanDays, `${path}.maxSpanDays`),
    today: str(r.today, `${path}.today`),
    endExclusiveDate: str(r.endExclusiveDate, `${path}.endExclusiveDate`),
    defaultStartDate: str(r.defaultStartDate, `${path}.defaultStartDate`),
    defaultEndDate: str(r.defaultEndDate, `${path}.defaultEndDate`),
  }
}

export function fetchFbaCurrentOptions(_params: null, signal: AbortSignal): Promise<FbaScopedCurrentOptions> {
  return getJson(endpoints.fbaInventory.options, { query: { mode: 'current' }, signal }, (raw) => {
    const r = rec(raw, '$')
    const mode = oneOf(r.mode, '$.mode', ['current'] as const)
    if (!bool(r.scoped, '$.scoped')) throw new ValidationError('$.scoped', 'true')
    const modes = rec(r.modes, '$.modes')
    if (Object.keys(modes).some((key) => key !== 'current')) {
      throw new ValidationError('$.modes', 'current mode only')
    }
    const paging = rec(r.paging, '$.paging')
    return {
      mode,
      scoped: true,
      modes: {
        current: parseModeOptions(modes.current, '$.modes.current'),
      },
      dateLimits: parseDateLimits(r.dateLimits, '$.dateLimits'),
      paging: { sizes: arr(paging.sizes, '$.paging.sizes', int), defaultSize: int(paging.defaultSize, '$.paging.defaultSize') },
      asOf: strOrNull(r.asOf, '$.asOf'),
    }
  })
}

export function fetchFbaOptions(_params: null, signal: AbortSignal): Promise<FbaOptions> {
  return getJson(endpoints.fbaInventory.options, { signal }, (raw) => {
    const r = rec(raw, '$')
    const modes = rec(r.modes, '$.modes')
    const paging = rec(r.paging, '$.paging')
    return {
      modes: {
        current: parseModeOptions(modes.current, '$.modes.current'),
        daily: parseModeOptions(modes.daily, '$.modes.daily'),
        movements: parseModeOptions(modes.movements, '$.modes.movements'),
      },
      dateLimits: parseDateLimits(r.dateLimits, '$.dateLimits'),
      paging: { sizes: arr(paging.sizes, '$.paging.sizes', int), defaultSize: int(paging.defaultSize, '$.paging.defaultSize') },
      asOf: strOrNull(r.asOf, '$.asOf'),
    }
  })
}

/**
 * The request body is the server's shared shape: keys a mode does not support are sent empty, so the
 * server never rejects a leaked filter. `queryEcho` must mirror it (echoMatching).
 */
export function fetchFbaRows<Row>(mode: FbaMode, parseRow: Parser<Row>) {
  return (params: { body: FbaQueryBody }, signal: AbortSignal): Promise<FbaListResponse<Row>> =>
    postJson(
      endpoints.fbaInventory.query(mode),
      { body: params.body, signal },
      (raw) => {
        const envelope = parseListEnvelope(raw, parseRow, echoMatching(params.body))
        const r = rec(raw, '$')
        return {
          ...envelope,
          dataVersion: str(r.dataVersion, '$.dataVersion'),
          batchIds: strArr(r.batchIds, '$.batchIds'),
          columns: strArr(r.columns, '$.columns'),
        }
      },
    )
}

export function fetchFbaRow<Row>(mode: FbaMode, parseRow: Parser<Row>) {
  return (params: FbaRowRequest, signal: AbortSignal): Promise<FbaRowResponse<Row>> =>
    getJson(
      endpoints.fbaInventory.row(mode),
      { query: { rowKey: params.rowKey, dataVersion: params.dataVersion }, signal },
      (raw) => {
        const envelope = parseItemEnvelope(raw, parseRow, echoMatching(params))
        const r = rec(raw, '$')
        return {
          ...envelope,
          columns: strArr(r.columns, '$.columns'),
          dataVersion: str(r.dataVersion, '$.dataVersion'),
        }
      },
    )
}

/** Row parser per mode, for the shared drawer (which knows its mode only at runtime). */
export const FBA_ROW_PARSERS: Record<FbaMode, Parser<FbaRow>> = {
  current: parseCurrentRow,
  daily: parseDailyRow,
  movements: parseMovementRow,
}
