// Catalog parity for the SellerSprite V2 migration: public catalog + module doc.
// Offline only: reads the real files; no network, browser, credentials or live calls.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import type { Catalog } from '../src/views/mcp/catalog'
import { filterCatalogTools } from '../src/views/mcp/catalog'

type Tool = Catalog['tools'][number]
const V2_ENDPOINT = 'https://mcp.sellersprite.com/v2/mcp'
const V2_NAMES = [
  'asin_detail', 'asin_list', 'asin_content_list', 'asin_related_list', 'asin_sales_trend', 'asin_prediction_sales', 'bsr_prediction_sales', 'keepa_trend',
  'category_search', 'category_stats_list', 'category_report_detail', 'category_trend', 'category_top_list', 'category_demand_trend', 'category_demand_report', 'category_ai_feature_list',
  'keyword_batch_info', 'keyword_trend', 'keyword_related_list', 'keyword_asin_list', 'asin_coreKeyword_trend', 'keyword_aba_list', 'keyword_aba_trend', 'keyword_conversion_analysis',
  'keyword_google_trend', 'asin_review_list', 'asin_review_list_extended', 'ads_insights_lookup', 'quota_remaining', 'external_search', 'external_detail', 'external.call',
]
const OTHER_COUNTS: Record<string, number> = { xydc: 56, 'sorftime-legacy': 41 }
const SS_SOURCES = ['sellersprite-mcp-interface', 'sellersprite-mcp-migration', 'sellersprite-mcp-changelog']

const catalogRaw = readFileSync(new URL('../public/mcp/catalog.json', import.meta.url), 'utf8')
const docRaw = readFileSync(new URL('../../docs/mcp-catalog.md', import.meta.url), 'utf8')
const catalog = JSON.parse(catalogRaw) as Catalog
const docLines = docRaw.split(/\r?\n/)
const ssTools = catalog.tools.filter(tool => tool.providerId === 'sellersprite')
const toolByName = (name: string): Tool => {
  const tool = ssTools.find(item => item.name === name)
  assert.ok(tool, `catalog tool missing: ${name}`)
  return tool
}
const reqField = (tool: Tool, path: string) => tool.requestFields.find(field => field.path === path)
const resField = (tool: Tool, path: string) => tool.responseFields.find(field => field.path === path)
const docSection = (name: string): string => {
  const start = docLines.findIndex(line => line.startsWith('##### `' + name + '` — '))
  assert.ok(start >= 0, `doc section missing: ${name}`)
  let end = docLines.findIndex((line, index) => index > start && (line.startsWith('##### `') || line.startsWith('### ')))
  if (end < 0) end = docLines.length
  return docLines.slice(start, end).join('\n')
}

describe('MCP catalog parity (SellerSprite V2)', () => {
  it('keeps 129 unique tools: 32 SellerSprite V2 plus the other 97', () => {
    assert.equal(catalog.schemaVersion, 1)
    assert.equal(catalog.tools.length, 129)
    assert.equal(new Set(catalog.tools.map(tool => tool.id)).size, 129)
    assert.equal(ssTools.length, 32)
    assert.deepEqual(ssTools.map(tool => tool.name), V2_NAMES)
    for (const tool of ssTools) {
      assert.equal(tool.id, 'sellersprite:' + tool.name)
      assert.equal(tool.interfaceKind, 'official-mcp')
      assert.equal(tool.availability, 'documented')
      assert.equal(tool.requestEndpoint, 'POST ' + V2_ENDPOINT)
      assert.deepEqual(tool.sourceIds, ['sellersprite-mcp-interface'])
      assert.deepEqual(tool.billingSourceIds, ['sellersprite-mcp-interface'])
    }
    for (const [providerId, count] of Object.entries(OTHER_COUNTS)) {
      assert.equal(catalog.tools.filter(tool => tool.providerId === providerId).length, count)
    }
    assert.equal(catalog.tools.filter(tool => tool.providerId !== 'sellersprite').length, 97)
  })

  it('describes only the V2 endpoint, placeholder auth and linked sources', () => {
    const provider = catalog.providers.find(item => item.id === 'sellersprite')
    assert.ok(provider)
    assert.equal(provider.endpoint, V2_ENDPOINT)
    assert.match(provider.authDescription, /secret-key/)
    assert.match(provider.authDescription, /<key>/)
    assert.equal(new Set(catalog.sources.map(source => source.id)).size, catalog.sources.length)
    assert.deepEqual(
      catalog.sources.filter(source => source.id.startsWith('sellersprite-')).map(source => source.id).sort(),
      [...SS_SOURCES].sort(),
    )
    for (const id of SS_SOURCES) {
      const source = catalog.sources.find(item => item.id === id)
      assert.ok(source)
      assert.equal(source.retrievedAt, '2026-12-21')
      assert.match(source.url, /^https:\/\/www\.sellersprite\.com\//)
    }
    const linked = new Set(catalog.sources.map(source => source.id))
    for (const tool of catalog.tools) {
      const ids = [...tool.sourceIds, ...(tool.billingSourceIds ?? []), ...tool.requestFields.flatMap(f => f.sourceIds), ...tool.responseFields.flatMap(f => f.sourceIds)]
      for (const id of ids) assert.ok(linked.has(id), `${tool.id} references unknown source ${id}`)
    }
    for (const text of [catalogRaw, docRaw]) {
      assert.ok(!text.includes('https://mcp.sellersprite.com/mcp'))
      assert.ok(!text.includes('api.sellersprite.com'))
      assert.ok(text.includes(V2_ENDPOINT))
    }
    for (const source of catalog.sources) {
      assert.ok(docLines.some(line => line.startsWith(`| ${source.id} | ${source.kind} |`)), `doc source row missing: ${source.id}`)
    }
    assert.ok(docRaw.includes('- 129 tools: Xiyou 56, SellerSprite 32'))
  })

  it('mirrors every V2 tool, field, category count and billing line in the doc', () => {
    for (const tool of ssTools) {
      const section = docSection(tool.name)
      assert.ok(section.includes('- id: `' + tool.id + '`'))
      assert.ok(section.includes(`**MCP 请求字段（${tool.requestFields.length}）**`))
      assert.ok(section.includes(`**MCP 响应字段（${tool.responseFields.length}）**`))
      for (const field of [...tool.requestFields, ...tool.responseFields]) {
        assert.ok(section.includes('| `' + field.path + '` |'), `${tool.name} doc missing field ${field.path}`)
      }
      assert.ok(section.includes(tool.creditRule))
    }
    assert.ok(!docRaw.includes('<details><summary>请求示例（原文）</summary>'))
    assert.ok(!docRaw.slice(docRaw.indexOf('### 卖家精灵')).includes('api.sellersprite.com'))
    const counts = new Map<string, number>()
    for (const tool of catalog.tools) counts.set(tool.categoryId, (counts.get(tool.categoryId) ?? 0) + 1)
    for (const category of catalog.categories) {
      assert.ok(docLines.includes(`- ${category.name} (${category.id}): ${counts.get(category.id) ?? 0}`))
    }
    assert.equal(filterCatalogTools(catalog, 'summary', '', '').length, 129)
    assert.equal(filterCatalogTools(catalog, '', '', '关键词').length, 70)
    assert.equal(filterCatalogTools(catalog, '', '', 'keyword').length, 67)
    assert.equal(filterCatalogTools(catalog, '', 'keywords-traffic', '').length, 42)
  })

  it('keeps the three collector field sets and V2 billing exceptions', () => {
    const aba = toolByName('keyword_aba_trend')
    for (const path of ['marketplace', 'keyword', 'metrics', 'granularity', 'dateRange', 'dateRange.startDate', 'dateRange.endDate']) assert.ok(reqField(aba, path), `keyword_aba_trend request ${path}`)
    assert.match(reqField(aba, 'metrics')?.description ?? '', /abaRank/)
    assert.match(reqField(aba, 'metrics')?.description ?? '', /abaSearchVolume/)
    for (const path of ['series.abaRank', 'series.abaRank[].value', 'series.abaRank[].date', 'series.abaSearchVolume', 'series.abaSearchVolume[].value', 'series.abaSearchVolume[].date']) {
      assert.ok(resField(aba, path), `keyword_aba_trend response ${path}`)
    }
    const list = toolByName('asin_list')
    for (const path of ['marketplace', 'categoryId', 'filterSub', 'subBsr.min', 'subBsr.max', 'page.cursor', 'page.size', 'includeFields', 'dataMonth']) assert.ok(reqField(list, path), `asin_list request ${path}`)
    for (const path of ['items[].asin', 'items[].availableDate', 'items[].reviewCount', 'items[].rating', 'items[].bsr']) assert.ok(resField(list, path), `asin_list response ${path}`)
    assert.match(resField(list, 'items[].availableDate')?.description ?? '', /firstReviewDate/)
    const detail = toolByName('asin_detail')
    for (const path of ['marketplace', 'asins', 'includeFields']) assert.ok(reqField(detail, path), `asin_detail request ${path}`)
    for (const path of ['items[].asin', 'items[].resultStatus', 'items[].coupon', 'items[].recordUpdatedAt', 'items[].firstRatingDate', 'items[].price', 'items[].rating', 'items[].reviewCount', 'items[].bsr']) {
      assert.ok(resField(detail, path), `asin_detail response ${path}`)
    }
    for (const section of [docSection('keyword_aba_trend'), docSection('asin_list'), docSection('asin_detail')]) {
      assert.ok(section.includes('| `marketplace` |'))
      assert.ok(section.includes('tools/call'))
    }
    assert.match(docSection('keyword_aba_trend'), /\| `series\.abaSearchVolume` \|/)
    assert.match(docSection('asin_list'), /\| `subBsr\.min` \|/)
    assert.match(docSection('asin_detail'), /\| `items\[\]\.recordUpdatedAt` \|/)
    for (const name of ['asin_review_list', 'asin_review_list_extended']) assert.match(toolByName(name).creditRule, /每 20 条扣 1 次/)
    assert.match(toolByName('asin_review_list').creditRule, /不足 20 条按 20 条算/)
    for (const name of ['quota_remaining', 'external_search', 'external_detail']) assert.match(toolByName(name).creditRule, /免费/)
    assert.match(toolByName('external.call').creditRule, /按目标能力计费/)
    assert.ok(toolByName('external.call').gaps.some(gap => gap.includes('outputSchema')))
  })
})
