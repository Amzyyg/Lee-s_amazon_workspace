// Display-only labels for listing source codes. Queries, filter option values and sorting keep the raw value.
import { t, type MessageKey } from '../../i18n'

const LISTING_STATUS_LABELS: Record<string, MessageKey> = {
  '0': 'listing.status.onSale',
  '2': 'listing.status.offSale',
  '3': 'listing.status.incomplete',
  '4': 'listing.status.deleted',
}

/** Status code from mart.listings.sales_state; any other code stays raw. */
export function listingStatusLabel(value: string | null): string | null {
  if (value === null) return null
  const key = LISTING_STATUS_LABELS[value.trim()]
  return key === undefined ? value : t(key)
}

const FULFILLMENT_LABELS: Record<string, string> = {
  AFN: 'FBA',
  MFN: 'FBM',
}

/** Fulfillment channel: the two known codes read as FBA/FBM, anything else stays raw. */
export function listingFulfillmentLabel(value: string | null): string | null {
  if (value === null) return null
  return FULFILLMENT_LABELS[value.trim()] ?? value
}

/** Only the one literal parent-listing relation the source publishes is translated. */
export function listingRelationSourceLabel(value: string | null): string | null {
  if (value === null) return null
  return value === 'source parent_listing_id' ? t('listing.relationSource.parentListing') : value
}
