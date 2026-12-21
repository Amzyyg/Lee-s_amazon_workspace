// Display-only labels of the Listings module: documented codes read as documented, unknown values stay raw.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { listingFulfillmentLabel, listingRelationSourceLabel, listingStatusLabel } from '../src/views/listings/listingLabels'

describe('listing display labels', () => {
  it('maps documented status and fulfillment codes and keeps unknown values raw', () => {
    assert.equal(listingStatusLabel('0'), '在售')
    assert.equal(listingStatusLabel(' 2 '), '停售')
    assert.equal(listingFulfillmentLabel('AFN'), 'FBA')
    assert.equal(listingFulfillmentLabel('MFN'), 'FBM')
    assert.equal(listingFulfillmentLabel('FBA'), 'FBA')
    assert.equal(listingStatusLabel('SYN_UNKNOWN_STATUS'), 'SYN_UNKNOWN_STATUS')
    assert.equal(listingFulfillmentLabel('SYN_UNKNOWN_CHANNEL'), 'SYN_UNKNOWN_CHANNEL')
    assert.equal(listingRelationSourceLabel('source parent_listing_id'), '来源父体关系')
    assert.equal(listingRelationSourceLabel('SYN other relation'), 'SYN other relation')
  })
})
