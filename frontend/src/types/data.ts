// Data exploration contracts (CONTENT_SCHEMA.md section 1). Opus-owned shape.
import type { Id, IsoTimestamp, ItemEnvelope, ListEnvelope, ValueState } from './common'

export type DatasetLayer = 'raw' | 'core' | 'mart'
export type DatasetLayerFilter = DatasetLayer | 'all'

export interface Dataset {
  datasetId: Id
  displayName: string
  layer: DatasetLayer
  description: string | null
  isProtected: boolean
  protectionReason: string | null
  rowCountEstimate: number | null
  recordOrderingRule: string | null
  freshnessAsOf: IsoTimestamp | null
  /** Always true for listed items; only allowlisted datasets are returned. */
  allowlisted: boolean
}

export interface CatalogQuery {
  text: string
  layer: DatasetLayerFilter
}

export type CatalogResponse = ListEnvelope<Dataset, CatalogQuery>

/** Metadata of one allowlisted dataset by id (protection, ordering rule, freshness). */
export type DatasetResponse = ItemEnvelope<Dataset, { datasetId: Id }>

export interface DatasetField {
  fieldName: string
  dataType: string
  explanation: string | null
  isRedacted: boolean
  nullable: boolean
}

export type SchemaResponse = ListEnvelope<DatasetField, { datasetId: Id }>

export interface PreviewCell {
  valueState: ValueState
  /** Display text; may be shortened by the server. */
  display: string
  /** Never truncated. Null when state is null/unknown/redacted. */
  fullValue: string | null
  isJson: boolean
  length: number | null
}

export type PreviewRow = Record<string, PreviewCell>

export interface PreviewQuery {
  datasetId: Id
  page: number
  pageSize: number
}

export interface PreviewResponse extends ListEnvelope<PreviewRow, PreviewQuery> {
  /** Field order of the preview columns. */
  fields: string[]
  recordOrderingRule: string | null
}
