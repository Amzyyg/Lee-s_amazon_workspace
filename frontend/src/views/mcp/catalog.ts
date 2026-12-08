export interface CatalogSource {
  id: string
  title: string
  url: string
  kind: string
  retrievedAt: string
  notes: string
}
export interface CatalogField {
  path: string
  type: string | null
  required: boolean | null
  description: string
  sourceIds: string[]
  evidence: string
  enum?: unknown
  example?: unknown
  default?: unknown
  nullable?: boolean
}
export interface RestReference {
  endpoint: string
  requestFields: CatalogField[]
  responseFields: CatalogField[]
  requestSchema: unknown
  responseSchema: unknown
  requestExample: unknown
  responseExample: unknown
  sourceIds: string[]
  notes: string
}
export interface CatalogTool {
  id: string
  providerId: string
  categoryId: string
  name: string
  title: string
  description: string
  interfaceKind: string
  availability: string
  requestFields: CatalogField[]
  responseFields: CatalogField[]
  sourceIds: string[]
  gaps: string[]
  monitoringNotes: string
  relatedRest?: RestReference
  billingSourceIds?: string[]
  responseExample?: unknown
  creditRule?: string
  costNote?: string
  requestEndpoint?: string
  requestExample?: unknown
}
export interface Catalog {
  schemaVersion: 1
  notes: { fieldContract: string }
  providers: { id: string; name: string; endpoint: string; authDescription: string; fieldContract: string; notes: string }[]
  categories: { id: string; name: string }[]
  sources: CatalogSource[]
  tools: CatalogTool[]
}
export const jsonText = (value: unknown): string => JSON.stringify(value, null, 2) ?? '未提供'
export const interfaceLabel = (kind: string): string => ({
  'official-mcp': '官方 MCP（文档记录）',
  'third-party': '第三方 MCP',
  'skill-reference': '旧版 / Skill 参考',
  cli: '命令行参考',
}[kind] ?? kind)
export const availabilityLabel = (state: string): string => state === 'documented' ? '文档已记录' : state === 'partial' ? '资料不完整' : state

export function filterCatalogTools(catalog: Catalog | null, providerId: string, categoryId: string, keyword: string): CatalogTool[] {
  const query = keyword.trim().toLocaleLowerCase()
  return (catalog?.tools ?? []).filter(tool => {
    if (providerId && providerId !== 'summary' && tool.providerId !== providerId) return false
    if (categoryId && tool.categoryId !== categoryId) return false
    const fields = [...tool.requestFields, ...tool.responseFields, ...(tool.relatedRest?.requestFields ?? []), ...(tool.relatedRest?.responseFields ?? [])]
    const category = catalog?.categories.find(item => item.id === tool.categoryId)?.name ?? ''
    return !query || [tool.id, tool.name, tool.title, tool.description, category, ...fields.map(field => field.path + ' ' + field.description)].join(' ').toLocaleLowerCase().includes(query)
  })
}
