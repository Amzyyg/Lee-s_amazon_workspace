import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { it } from 'node:test'
import { createSSRApp } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { t } from '../src/i18n'
import MatchChip from '../src/views/advertising/components/MatchChip.vue'
import CopyButton from '../src/components/value/CopyButton.vue'

it('global keyword SQL carries all five metrics through the selected period and final projection', () => {
  const source = readFileSync('../backend/Modules/AdvertisingWorkflowQueries.cs', 'utf8')
  const sql = source.slice(source.indexOf('private static async Task<List<Dictionary<string, object?>>> KeywordRecords('), source.indexOf('// Search-term sums'))
  for (const field of ['impressions', 'clicks', 'cost', 'ad_sales', 'ad_orders']) {
    assert.ok(sql.includes(`sum(CASE WHEN business_date BETWEEN @start AND @end THEN ${field} END) AS ${field}`), field)
    assert.ok(sql.includes(`sum(${field}) OVER keyword_identity AS total_${field}`), field)
    assert.ok(sql.includes(`w.total_${field} AS ${field}`), field)
  }
  assert.ok(sql.includes("'keyword' AS report_kind"))
  assert.ok(sql.includes("jsonb_build_object('rate_month',rate_month,'cost',cost,'ad_sales',ad_sales)"))
  assert.ok(sql.includes('latest.bid,latest.business_date AS metadata_date'))
  assert.equal(sql.includes('coalesce(sum('), false)
})

it('global target search terms render cached Chinese without a globalTerms-only gate', () => {
  const source = readFileSync('src/views/advertising/detail/GlobalPanel.vue', 'utf8')
  assert.ok(source.includes('...data.searchTerms.map(term => term.query)'))
  assert.ok(source.includes('<div v-if="translation.text(term.query)"'))
  assert.equal(source.includes("tab === 'globalTerms' && translation.text(term.query)"), false)
})

it('same-name presence chips use compact Chinese labels without changing ordinary match names', async () => {
  for (const [kind, expected] of [['broad', '泛1'], ['phrase', '组—'], ['exact', '精2']] as const) {
    const count = kind === 'broad' ? 1 : kind === 'exact' ? 2 : '—'
    const label = `${t(`ads.match.short.${kind}`)}${count}`
    assert.equal(label, expected)
    const html = await renderToString(createSSRApp(MatchChip, { kind, label, none: count === '—' }))
    assert.ok(html.includes(expected))
  }
  assert.equal(t('ads.match.broad'), '广泛')
  const source = readFileSync('src/views/advertising/detail/GlobalPanel.vue', 'utf8')
  assert.ok(source.includes('ads.match.short.${kind}'))
  assert.ok(source.includes('${kindLabel(p.matchKind)}${p.recordCount'))
})

it('same-name chips with an absent displayed value use the neutral gray class that outranks every kind colour', async () => {
  const source = readFileSync('src/views/advertising/detail/GlobalPanel.vue', 'utf8')
  assert.ok(source.includes(':neutral="p.recordCount === 0 || !p.enabledCount"'))
  const css = readFileSync('src/views/advertising/ads.css', 'utf8')
  assert.match(css, /\.ads-mk\.ads-mk--neutral\s*\{[^}]*color:\s*var\(--yfn-gray-700\);[^}]*background:\s*var\(--yfn-gray-100\);/)
  for (const [kind, label, neutral] of [['broad', '泛1', false], ['phrase', '组—', true], ['exact', '精—', true]] as const) {
    const html = await renderToString(createSSRApp(MatchChip, { kind, label, neutral }))
    assert.ok(html.includes(label))
    assert.equal(html.includes('ads-mk--neutral'), neutral, label)
    assert.ok(html.includes(`ads-mk--${kind}`), 'kind and metadata distinction is kept')
  }
})

it('table copy actions are icon-only next to the original text and keep the exact copied value', async () => {
  const html = await renderToString(createSSRApp(CopyButton, { text: 'a\nb', label: 'blue ring', icon: true }))
  assert.ok(html.includes('copy--icon') && html.includes('aria-label="复制: blue ring"'))
  assert.equal(html.includes('copy__text'), false, 'no visible copy label in the cell')
  const read = (path: string): string => readFileSync(path, 'utf8')
  const global = read('src/views/advertising/detail/GlobalPanel.vue')
  assert.ok(global.includes(`<CopyButton :text="term.spellings.join('\\n')" :label="term.query" icon />`))
  const searchTerms = read('src/views/advertising/detail/SearchTermsPanel.vue')
  assert.ok(searchTerms.includes('<CopyButton v-if="hasText(row.searchTerm)" :text="row.searchTerm"'))
  assert.ok(searchTerms.includes(`:text="row.spellings.map((s) => s.query).join('\\n')"`), 'aggregate copies every exact spelling')
  assert.ok(read('src/views/advertising/detail/ReportTable.vue').includes('<CopyButton v-if="hasText(row.text)" :text="row.text"'))
})
