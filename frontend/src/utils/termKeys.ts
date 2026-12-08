// Client-built keys for rows the API does not key itself (campaign detail search terms).
// Keys are built from stable IDs and the source family only, never from display names of groups or targets.
// The search-term text is part of the identity because a search term has no ID of its own.
// When the API supplies a server itemKey, it must be preferred over these (see API_CONTRACT.md section 4).

/** Group key format shared with the API contract: campaignId ":" (adGroupId or "-"). */
export function buildGroupKey(campaignId: string, adGroupId: string | null): string {
  return `${campaignId}:${adGroupId ?? '-'}`
}

/**
 * Campaign option ids used by the term-analysis campaign picker are composite: marketId ":" campaignId.
 * The market id is everything before the FIRST colon (market ids contain no colon); the campaign id is the rest.
 */
export function campaignOptionId(marketId: string | null, campaignId: string | null): string | null {
  if (!marketId || !campaignId) return null
  return `${marketId}:${campaignId}`
}

export function parseCampaignOptionId(id: string): { marketId: string; campaignId: string } | null {
  const split = id.indexOf(':')
  if (split <= 0 || split === id.length - 1) return null
  return { marketId: id.slice(0, split), campaignId: id.slice(split + 1) }
}

export interface SearchTermKeyParts {
  campaignId: string
  adGroupId: string | null
  targetId: string | null
  sourceFamily: 'keyword' | 'productTarget'
  searchTerm: string
}

/**
 * Unique, collision-safe key: every part is percent-encoded before joining, so a ":" or "|" inside a
 * search term can never merge two different rows. The family is included so that a keyword-sourced and a
 * product-target-sourced row with the same term never share a key (AC-ADV-37).
 */
export function buildSearchTermKey(parts: SearchTermKeyParts): string {
  return [
    'st',
    encodeURIComponent(parts.campaignId),
    encodeURIComponent(parts.adGroupId ?? '-'),
    encodeURIComponent(parts.targetId ?? '-'),
    parts.sourceFamily,
    encodeURIComponent(parts.searchTerm),
  ].join('|')
}
