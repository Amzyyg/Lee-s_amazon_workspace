// Pure helpers of the MCP 接口目录 (/mcp): validation of the published static catalogue (mcp/catalog.json) and the
// provider / category / keyword filter. Nothing here fetches, calls tools/list or tools/call, or talks to a provider.
// The asset is a published documentation snapshot: its field tables are evidence-tagged source records, not a live schema.
const fail = (path, rule) => { throw new Error(`目录校验失败：${path} ${rule}`) }
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const obj = (value, path) => { if (!isRecord(value)) fail(path, '不是对象'); return value }
const arr = (value, path) => { if (!Array.isArray(value)) fail(path, '不是列表'); return value }
const str = (value, path) => { if (typeof value !== 'string') fail(path, '缺少文本'); return value }
const optionalStr = (value, path) => value === undefined || value === null ? '' : str(value, path)
const boolOrNull = (value, path) => value === undefined || value === null ? null : (typeof value === 'boolean' ? value : fail(path, '不是布尔值'))
const strArray = (value, path) => arr(value, path).map((item, index) => str(item, `${path}[${index}]`))
const optional = (value, path, parse) => value === undefined || value === null ? null : parse(value, path)

export const interfaceKindLabels = {
  'official-mcp': '官方 MCP（文档记录）',
  'third-party': '第三方 MCP',
  'skill-reference': '旧版 / Skill 参考',
  cli: '命令行参考',
}
export const availabilityLabels = { documented: '文档已记录', partial: '资料不完整' }
export const evidenceLabels = { schema: 'Schema', documentation: '文档', example: '示例推导', unknown: '未确定' }

export const interfaceLabel = (kind) => interfaceKindLabels[kind] || kind
export const availabilityLabel = (state) => availabilityLabels[state] || state
export const evidenceLabel = (value) => evidenceLabels[value] || value
/** JSON of any catalogue value (enum / example / default / schema); an absent value is stated, never invented. */
export const jsonText = (value) => {
  const text = JSON.stringify(value, null, 2)
  return text === undefined ? '未提供' : text
}

function parseField(raw, path) {
  const row = obj(raw, path)
  return {
    path: str(row.path, `${path}.path`),
    type: optionalStr(row.type, `${path}.type`) || null,
    // required=null means the source did not state it; it is NOT "optional".
    required: boolOrNull(row.required, `${path}.required`),
    description: optionalStr(row.description, `${path}.description`),
    sourceIds: strArray(row.sourceIds, `${path}.sourceIds`),
    evidence: str(row.evidence, `${path}.evidence`),
    // Absent enum/example/default stay undefined: the page then states 未提供 instead of inventing a value.
    enum: row.enum,
    example: row.example,
    default: row.default,
    nullable: row.nullable === undefined || row.nullable === null ? null : typeof row.nullable === 'boolean' ? row.nullable : fail(`${path}.nullable`, '不是布尔值'),
  }
}
const parseFields = (value, path) => arr(value, path).map((item, index) => parseField(item, `${path}[${index}]`))

function parseRest(raw, path) {
  const row = obj(raw, path)
  return {
    endpoint: str(row.endpoint, `${path}.endpoint`),
    requestFields: parseFields(row.requestFields, `${path}.requestFields`),
    responseFields: parseFields(row.responseFields, `${path}.responseFields`),
    requestSchema: row.requestSchema === undefined ? null : row.requestSchema,
    responseSchema: row.responseSchema === undefined ? null : row.responseSchema,
    requestExample: row.requestExample === undefined ? null : row.requestExample,
    responseExample: row.responseExample === undefined ? null : row.responseExample,
    sourceIds: strArray(row.sourceIds, `${path}.sourceIds`),
    notes: optionalStr(row.notes, `${path}.notes`),
  }
}

function parseTool(raw, path) {
  const row = obj(raw, path)
  return {
    id: str(row.id, `${path}.id`),
    providerId: str(row.providerId, `${path}.providerId`),
    categoryId: str(row.categoryId, `${path}.categoryId`),
    name: str(row.name, `${path}.name`),
    title: str(row.title, `${path}.title`),
    description: optionalStr(row.description, `${path}.description`),
    interfaceKind: str(row.interfaceKind, `${path}.interfaceKind`),
    availability: str(row.availability, `${path}.availability`),
    requestFields: parseFields(row.requestFields, `${path}.requestFields`),
    responseFields: parseFields(row.responseFields, `${path}.responseFields`),
    sourceIds: strArray(row.sourceIds, `${path}.sourceIds`),
    gaps: strArray(row.gaps, `${path}.gaps`),
    monitoringNotes: optionalStr(row.monitoringNotes, `${path}.monitoringNotes`),
    creditRule: optionalStr(row.creditRule, `${path}.creditRule`),
    costNote: optionalStr(row.costNote, `${path}.costNote`),
    billingSourceIds: row.billingSourceIds === undefined || row.billingSourceIds === null ? [] : strArray(row.billingSourceIds, `${path}.billingSourceIds`),
    requestEndpoint: optionalStr(row.requestEndpoint, `${path}.requestEndpoint`),
    requestExample: row.requestExample === undefined ? null : row.requestExample,
    responseExample: row.responseExample === undefined ? null : row.responseExample,
    relatedRest: optional(row.relatedRest, `${path}.relatedRest`, parseRest),
  }
}

/**
 * Validates the whole catalogue and normalizes it. A wrong shape, an unresolved provider/category/source reference or a
 * duplicate tool id is a visible error (the page never renders a partially understood catalogue or a generic JSON dump).
 */
export function parseMcpCatalog(raw) {
  const row = obj(raw, 'catalog')
  if (row.schemaVersion !== 1) fail('catalog.schemaVersion', '不是 1')
  const notesRow = obj(row.notes, 'catalog.notes')
  const notes = {}
  for (const [key, value] of Object.entries(notesRow)) if (typeof value === 'string') notes[key] = value
  if (typeof notes.fieldContract !== 'string') fail('catalog.notes.fieldContract', '缺失')
  const providers = arr(row.providers, 'catalog.providers').map((item, index) => {
    const path = `catalog.providers[${index}]`
    const provider = obj(item, path)
    return {
      id: str(provider.id, `${path}.id`),
      name: str(provider.name, `${path}.name`),
      endpoint: optionalStr(provider.endpoint, `${path}.endpoint`),
      authDescription: optionalStr(provider.authDescription, `${path}.authDescription`),
      fieldContract: optionalStr(provider.fieldContract, `${path}.fieldContract`),
      notes: optionalStr(provider.notes, `${path}.notes`),
    }
  })
  const categories = arr(row.categories, 'catalog.categories').map((item, index) => {
    const path = `catalog.categories[${index}]`
    const category = obj(item, path)
    return { id: str(category.id, `${path}.id`), name: str(category.name, `${path}.name`) }
  })
  const sources = arr(row.sources, 'catalog.sources').map((item, index) => {
    const path = `catalog.sources[${index}]`
    const source = obj(item, path)
    return {
      id: str(source.id, `${path}.id`),
      title: str(source.title, `${path}.title`),
      url: optionalStr(source.url, `${path}.url`),
      kind: optionalStr(source.kind, `${path}.kind`),
      retrievedAt: optionalStr(source.retrievedAt, `${path}.retrievedAt`),
      notes: optionalStr(source.notes, `${path}.notes`),
    }
  })
  const tools = arr(row.tools, 'catalog.tools').map((item, index) => parseTool(item, `catalog.tools[${index}]`))

  const providerIds = new Set(providers.map((item) => item.id))
  const categoryIds = new Set(categories.map((item) => item.id))
  const sourceIds = new Set(sources.map((item) => item.id))
  const toolIds = new Set()
  const ref = (ids, path) => { for (const id of ids) if (!sourceIds.has(id)) fail(path, `来源 ${id} 未在 sources 中定义`) }
  for (const tool of tools) {
    if (toolIds.has(tool.id)) fail(`catalog.tools[${tool.id}]`, 'id 重复')
    toolIds.add(tool.id)
    if (!providerIds.has(tool.providerId)) fail(`catalog.tools[${tool.id}].providerId`, '未在 providers 中定义')
    if (!categoryIds.has(tool.categoryId)) fail(`catalog.tools[${tool.id}].categoryId`, '未在 categories 中定义')
    ref(tool.sourceIds, `catalog.tools[${tool.id}].sourceIds`)
    ref(tool.billingSourceIds, `catalog.tools[${tool.id}].billingSourceIds`)
    for (const field of [...tool.requestFields, ...tool.responseFields]) ref(field.sourceIds, `catalog.tools[${tool.id}] 字段 ${field.path}`)
    if (tool.relatedRest) {
      ref(tool.relatedRest.sourceIds, `catalog.tools[${tool.id}].relatedRest.sourceIds`)
      for (const field of [...tool.relatedRest.requestFields, ...tool.relatedRest.responseFields]) ref(field.sourceIds, `catalog.tools[${tool.id}] REST 字段 ${field.path}`)
    }
  }
  return { schemaVersion: 1, collectedAt: optionalStr(row.collectedAt, 'catalog.collectedAt'), notes, providers, categories, sources, tools }
}

/** Provider tab values: `summary` (cross-provider comparison) plus every provider id of the catalogue. */
export const catalogTabs = (catalog) => ['summary', ...(catalog?.providers || []).map((item) => item.id)]

/**
 * Same filter as the original browser: provider (or `summary`/empty = every provider), category and a keyword over the
 * tool identity, its category name and every field path/description (request, response and related REST).
 */
export function filterCatalogTools(catalog, providerId, categoryId, keyword) {
  const query = String(keyword || '').trim().toLocaleLowerCase()
  return (catalog?.tools || []).filter((tool) => {
    if (providerId && providerId !== 'summary' && tool.providerId !== providerId) return false
    if (categoryId && tool.categoryId !== categoryId) return false
    if (!query) return true
    const fields = [...tool.requestFields, ...tool.responseFields, ...(tool.relatedRest?.requestFields || []), ...(tool.relatedRest?.responseFields || [])]
    const category = catalog?.categories.find((item) => item.id === tool.categoryId)?.name || ''
    return [tool.id, tool.name, tool.title, tool.description, category, ...fields.map((field) => `${field.path} ${field.description}`)].join(' ').toLocaleLowerCase().includes(query)
  })
}

export const countOfficialTools = (catalog) => (catalog?.tools || []).filter((tool) => tool.interfaceKind === 'official-mcp').length
