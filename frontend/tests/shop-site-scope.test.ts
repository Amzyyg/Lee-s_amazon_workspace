// Linked shop / site filters: grouping by exact published label, id expansion, dependent sites, user-change clearing.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { chosenGroupKeys, groupedShopSet, scopedSiteSet, shopGroups, shopIdsAfterChange, sitesAfterShopChange } from '../src/components/form/shopScope'
import type { OptionSet } from '../src/types/common'
import { sitesOfShop } from '../src/views/salesPersonnel/spModel'

const opt = (id: string, label: string) => ({ id, label, source: 'syn' })
const shops: OptionSet = { state: 'available', unavailableReason: null, options: [opt('m1', 'AZ01'), opt('m2', 'AZ01'), opt('m3', 'AZ12')] }
const sites: OptionSet = { state: 'available', unavailableReason: null, options: [opt('m1', 'AZ01UK'), opt('m2', 'AZ01DE'), opt('m3', 'AZ12FR')] }

describe('shop / site scope', () => {
  const groups = shopGroups(shops)

  it('groups shops by exact label and shows one option per group', () => {
    assert.deepEqual(groups.map((g) => [g.label, g.ids]), [['AZ01', ['m1', 'm2']], ['AZ12', ['m3']]])
    assert.deepEqual(groupedShopSet(shops)?.options.map((o) => o.label), ['AZ01', 'AZ12'])
    assert.equal(groupedShopSet(null), null)
  })

  it('derives chosen groups from real ids and expands a newly chosen group to its existing ids', () => {
    assert.deepEqual(chosenGroupKeys(groups, ['m3']), [groups[1]!.key])
    assert.deepEqual(chosenGroupKeys(groups, ['m2']), [groups[0]!.key], 'a subset still shows its shop')
    assert.deepEqual(shopIdsAfterChange(groups, [], [groups[0]!.key]), ['m1', 'm2'])
    assert.deepEqual(shopIdsAfterChange(groups, ['m3'], [groups[0]!.key, groups[1]!.key]), ['m1', 'm2', 'm3'])
  })

  it('keeps a bookmarked subset until the user changes that shop, and drops removed / unknown ids', () => {
    assert.deepEqual(shopIdsAfterChange(groups, ['m2'], [groups[0]!.key]), ['m2'], 'not broadened to m1')
    assert.deepEqual(shopIdsAfterChange(groups, ['m2', 'zz'], [groups[0]!.key, groups[1]!.key]), ['m2', 'm3'])
    assert.deepEqual(shopIdsAfterChange(groups, ['m1', 'm2'], []), [])
  })

  it('narrows site choices to the chosen shops and keeps real site labels', () => {
    assert.equal(scopedSiteSet(sites, [], []), sites, 'no shop chosen -> all sites')
    assert.deepEqual(scopedSiteSet(sites, ['m1', 'm2'], [])?.options.map((o) => o.label), ['AZ01UK', 'AZ01DE'])
    assert.deepEqual(scopedSiteSet(sites, ['m3'], ['m1'])?.options.map((o) => o.id), ['m1', 'm3'], 'an inherited selected site stays visible')
    assert.equal(scopedSiteSet(sites, ['nope'], [])?.state, 'empty')
    assert.equal(scopedSiteSet(null, ['m1'], []), null)
  })

  it('clears cross-shop site values only through the shop-change helper', () => {
    assert.deepEqual(sitesAfterShopChange(['m3'], ['m1', 'm3']), ['m3'])
    assert.deepEqual(sitesAfterShopChange([], ['m1', 'm3']), ['m1', 'm3'])
  })

  it('sales personnel: sites follow the chosen shop name, no shop keeps all sites', () => {
    const rows = [{ shop: 'AZ01', site: 'UK' }, { shop: 'AZ01', site: 'DE' }, { shop: 'AZ12', site: 'FR' }] as never[]
    assert.deepEqual(sitesOfShop(rows, 'AZ01'), ['DE', 'UK'])
    assert.deepEqual(sitesOfShop(rows, ''), ['DE', 'FR', 'UK'])
  })
})
