import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import { t } from '../src/i18n'
import type { TransitSummaryRow } from '../src/types/fbaTransit'
import { AGING_BUCKET_KEYS, type AgingBucket, type AgingCategory, type AgingMetric } from '../src/types/inventoryAging'
import { buildTransitChart, laneKey, orderTransitSummary } from '../src/views/fbaTransit/transitChart'
import {
  buildBucketRows,
  buildCategoryDonut,
  buildQuantityDonut,
  buildValueDonut,
  CATEGORY_MAX_SEGMENTS,
} from '../src/views/inventoryAging/agingModel'

const metric = (value: string | null, missingRows = 0, knownValue = value ?? '0'): AgingMetric => ({
  value,
  knownValue,
  missingRows,
})

function completeBuckets(): AgingBucket[] {
  return AGING_BUCKET_KEYS.map((key, index) => ({
    key,
    minDays: 0,
    maxDays: null,
    quantity: metric(String((index + 1) * 100)),
    value: metric(String((index + 1) * 200000)),
  }))
}

const transitSummaryFixture: TransitSummaryRow[] = [
  {
    region: 'EU',
    mode: 'sea',
    days30: { count: 0, averageDays: null },
    days60: { count: 3, averageDays: 42.5 },
  },
  {
    region: 'UK',
    mode: 'truck',
    days30: { count: 4, averageDays: 12.3 },
    days60: { count: 9, averageDays: 13.8 },
  },
]

describe('FBA Inventory Aging and FBA Transit visual analytics redesign', () => {
  it('wires all three prominent doughnut cards, interactive age-bucket palette chips and keyboard-accessible legend pin buttons in InventoryAgingView', () => {
    const view = readFileSync(new URL('../src/views/inventoryAging/InventoryAgingView.vue', import.meta.url), 'utf8')
    const donutCard = readFileSync(new URL('../src/views/inventoryAging/AgingDonutCard.vue', import.meta.url), 'utf8')
    const kpiStrip = readFileSync(new URL('../src/views/inventoryAging/AgingKpiStrip.vue', import.meta.url), 'utf8')

    // All three donut models are built and mounted into AgingDonutCard
    assert.ok(view.includes('buildValueDonut(data.value.buckets)'))
    assert.ok(view.includes('buildQuantityDonut(data.value.buckets)'))
    assert.ok(view.includes('buildCategoryDonut(data.value.categories, data.value.summary.over90Quantity)'))
    assert.equal(view.match(/<AgingDonutCard\b/g)?.length, 3)

    // Interactive bucket palette chips coordinate bucket pin/hover without firing network requests
    assert.ok(view.includes('class="ag-palette-chip"'))
    assert.ok(view.includes(':aria-pressed="pinnedBucketKey === row.key"'))

    // Grouped KPI deck separates Valuation (3 money metrics) from >90d and >180d exposure tiers
    assert.ok(kpiStrip.includes('ag-kpi-group--money'))
    assert.ok(kpiStrip.includes('ag-kpi-tier--over90'))
    assert.ok(kpiStrip.includes('ag-kpi-tier--over180'))

    // AgingDonutCard renders a 216px ECharts doughnut with center readout and a native <button> per legend row for keyboard segment pinning
    assert.ok(donutCard.includes('height="216px"'))
    assert.ok(donutCard.includes('class="ag-ring__center"'))
    assert.ok(donutCard.includes('class="ag-legend__btn"'))
    assert.ok(donutCard.includes(':aria-pressed="currentKey === entry.key"'))
    assert.ok(donutCard.includes('@click.stop="togglePin(entry.key)"'))
  })

  it('preserves partial/incomplete ring gates across all three aging doughnuts so partial subtotals never draw a 100% ring', () => {
    const complete = completeBuckets()
    const valueOk = buildValueDonut(complete)
    const qtyOk = buildQuantityDonut(complete)
    assert.equal(valueOk.state, 'ok')
    assert.ok(valueOk.option !== null)
    assert.equal(valueOk.totalText, '300.00')
    assert.equal(qtyOk.state, 'ok')
    assert.ok(qtyOk.option !== null)
    assert.equal(qtyOk.totalText, '1,500')

    // Missing value in one bucket withholds the value ring (partial) while quantity ring stays drawn (ok)
    const partialValueBuckets = complete.map((b) =>
      b.key === 'age0To30' ? { ...b, value: metric(null, 2, '150000') } : b,
    )
    const valuePartial = buildValueDonut(partialValueBuckets)
    assert.equal(valuePartial.state, 'partial')
    assert.equal(valuePartial.option, null)
    assert.equal(valuePartial.totalText, null)
    assert.ok(valuePartial.entries.every((entry) => entry.share === null))
    assert.equal(buildQuantityDonut(partialValueBuckets).state, 'ok')

    // Ledger rows mirror the same gate: value shares are withheld while quantity shares remain available
    const rows = buildBucketRows(partialValueBuckets)
    assert.ok(rows.every((row) => row.value.share === null))
    assert.ok(rows.every((row) => row.quantity.share !== null))
  })

  it('collapses >7 complete categories into Others in the category donut while keeping the full category ranking drawer', () => {
    const categories: AgingCategory[] = Array.from({ length: 9 }, (_, index) => ({
      categoryCode: `CAT-${index + 1}`,
      categoryName: `Category ${index + 1}`,
      quantity: metric(String((index + 1) * 10)),
      skuCount: index + 1,
    }))
    const ring = buildCategoryDonut(categories, metric('450'))
    assert.equal(ring.state, 'ok')
    assert.ok(ring.option !== null)
    assert.equal(ring.entries.length, CATEGORY_MAX_SEGMENTS + 1)
    assert.equal(ring.entries[CATEGORY_MAX_SEGMENTS]?.key, '__others')
    assert.equal(ring.entries[CATEGORY_MAX_SEGMENTS]?.text, '30')

    // Incomplete >90d gate withholds the category donut ring even if individual category rows are complete
    const gatedOut = buildCategoryDonut(categories, metric(null, 1, '450'))
    assert.equal(gatedOut.state, 'partial')
    assert.equal(gatedOut.option, null)

    const view = readFileSync(new URL('../src/views/inventoryAging/InventoryAgingView.vue', import.meta.url), 'utf8')
    assert.ok(view.includes('v-if="hasCollapsedCategories" class="ag-cat-drawer"'))
    assert.ok(view.includes('<AgingCategoryRanking :categories="data.categories" :total="data.summary.over90Quantity" />'))
  })

  it('builds the FBA transit grouped bar chart with localized bar labels, non-zero empty-sample omission and lane focus dimming', () => {
    const ordered = orderTransitSummary(transitSummaryFixture)
    assert.deepEqual(ordered.map(laneKey), ['UK:truck', 'EU:sea'])

    const model = buildTransitChart(transitSummaryFixture, 30, 'UK:truck')
    assert.equal(model.hasBars, true)

    const series = model.option.series as Array<{
      id: string
      data: Array<string | { value: number; itemStyle: { opacity: number } }>
      label: { formatter: (params: unknown) => string }
    }>
    assert.equal(series.length, 2)

    const s30 = series[0]!
    const s60 = series[1]!
    // UK:truck has 30d and 60d samples; EU:sea has no 30d sample ('-', never 0) and a 60d sample
    assert.equal(typeof s30.data[0], 'object')
    assert.equal(s30.data[1], '-')
    assert.equal(typeof s60.data[1], 'object')

    // Focused lane ('UK:truck', index 0) keeps full opacity while non-focused lane ('EU:sea', index 1) is dimmed
    const uk60 = s60.data[0] as { value: number; itemStyle: { opacity: number } }
    const eu60 = s60.data[1] as { value: number; itemStyle: { opacity: number } }
    assert.ok(uk60.itemStyle.opacity > eu60.itemStyle.opacity)

    // Bar label uses localized fbaTransit.chart.barLabel key and omits empty samples
    assert.equal(s30.label.formatter({ dataIndex: 0 }), t('fbaTransit.chart.barLabel', { days: '12.3', count: '4' }))
    assert.equal(s30.label.formatter({ dataIndex: 1 }), '')
  })

  it('wires FBA transit localized lane card units/samples, local chart scroll container, collapsed matrix drawer, async dirty-draft carry and reactive detail row highlight callback', () => {
    const view = readFileSync(new URL('../src/views/fbaTransit/FbaTransitView.vue', import.meta.url), 'utf8')
    const chartComp = readFileSync(new URL('../src/views/fbaTransit/TransitSummaryChart.vue', import.meta.url), 'utf8')
    const detailTable = readFileSync(new URL('../src/views/fbaTransit/TransitDetailTable.vue', import.meta.url), 'utf8')
    const css = readFileSync(new URL('../src/views/fbaTransit/fbaTransit.css', import.meta.url), 'utf8')

    // Lane cards use localized unit and sample count keys instead of hardcoded 'd' or bare integers
    assert.ok(view.includes("t('fbaTransit.unit.days')"))
    assert.ok(view.includes("t('fbaTransit.lane.samples', { count: countText(lane.days30) })"))
    assert.ok(view.includes("t('fbaTransit.lane.samples', { count: countText(lane.days60) })"))
    assert.ok(!view.includes('<small>d</small>'))

    // Companion summary matrix drawer is collapsed by default (no `open` attribute) with a chevron indicator
    assert.ok(view.includes('<details class="ft-overview__matrix">'))
    assert.ok(!view.includes('<details class="ft-overview__matrix" open>'))
    assert.ok(view.includes('class="ft-matrix-toggle__chev"'))

    // Chart is wrapped in a local horizontal scroll container with inner min-width and narrow-screen lane strip carousel
    assert.ok(chartComp.includes('class="ft-chart-scroll"'))
    assert.ok(chartComp.includes('class="ft-chart-inner"'))
    assert.ok(css.includes('.ft-chart-inner'))
    assert.ok(css.includes('min-width: 640px'))
    assert.ok(css.includes('@media (max-width: 899px)'))

    // Lane focus only mutates local pinnedLane/hoveredLane refs; detail window/page transitions carry dirty draft across async route.query updates
    assert.ok(view.includes('function togglePinnedLane(key: string): void {\n  pinnedLane.value = pinnedLane.value === key ? null : key\n}'))
    assert.ok(view.includes('let pendingDraftCarry: { expectedApplied: TransitQuery; draft: TransitQuery } | null = null'))
    assert.ok(view.includes('if (sameTransitQuery(applied.value, carry.expectedApplied)) {\n        qs.draft.value = { ...carry.draft }\n      }'))
    assert.ok(view.includes('patchAppliedPreservingDraft({ windowDays, page: 1 })'))
    assert.ok(view.includes('patchAppliedPreservingDraft({ page })'))
    assert.ok(view.includes('patchAppliedPreservingDraft({ pageSize, page: 1 })'))

    // TransitDetailTable computes a fresh rowClass callback whenever focusedLane changes so el-table recomputes row classes without remounting or losing ft-row--excluded
    assert.ok(detailTable.includes('const rowClass = computed(() => {\n  const focused = props.focusedLane\n  return (info: { row: TransitRow }): string => {'))
    assert.ok(detailTable.includes("if (info.row.exclusionReason !== null) classes.push('ft-row--excluded')"))
    assert.ok(detailTable.includes("classes.push(rowLaneKey(info.row) === focused ? 'ft-row--lane-focus' : 'ft-row--lane-dim')"))
  })
})
