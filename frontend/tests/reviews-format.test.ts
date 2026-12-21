// Display-only labels of the Product Reviews module: documented codes read in Chinese, unknown values stay raw.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { dispositionLabel, healthLabel, returnReasonLabel, returnStatusLabel } from '../src/views/reviews/reviewsFormat'

describe('reviews display labels', () => {
  it('shows documented codes in Chinese, tolerates case and spaces, and keeps unknown values raw', () => {
    assert.equal(returnReasonLabel('NOT_COMPATIBLE'), '不兼容')
    assert.equal(returnReasonLabel('  not_compatible  '), '不兼容')
    assert.equal(returnReasonLabel('SYN_UNKNOWN_REASON'), 'SYN_UNKNOWN_REASON')
    assert.equal(healthLabel('verypoor'), '很差')
    assert.equal(healthLabel(' VeryPoor '), '很差')
    assert.equal(healthLabel('Very poor'), '很差')
    assert.equal(healthLabel('VERY_POOR'), '很差')
    assert.equal(healthLabel('SYN_UNKNOWN_HEALTH'), 'SYN_UNKNOWN_HEALTH')
    assert.equal(returnStatusLabel('reimbursed'), '已赔偿')
    assert.equal(dispositionLabel('  SELLABLE '), '可售')
    assert.equal(dispositionLabel('SYN_UNKNOWN_DISPOSITION'), 'SYN_UNKNOWN_DISPOSITION')
  })
})
