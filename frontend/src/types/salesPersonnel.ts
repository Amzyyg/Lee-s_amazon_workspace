// Sales personnel allocation types (docs/sales-personnel-contract.md). All JSON is camelCase. The module revision is a
// decimal STRING; column indices in `mapping` are 1-based, `cells` arrays are zero-based in original column order.

export const SP_FIELDS = ['date', 'sequence', 'sku', 'asin', 'parentAsin', 'shop', 'site', 'operatorName', 'operatorGroup'] as const
export type SpField = (typeof SP_FIELDS)[number]
/** Only the parent ASIN mapping is optional. */
export const SP_OPTIONAL_FIELDS: readonly SpField[] = ['parentAsin']

export interface SpColumn {
  index: number
  name: string
}

export type SpMapping = Partial<Record<SpField, number>>

export interface SpSettings {
  revision: string
  targetGroup: string
  knownOperators: string[]
  selectedOperators: string[]
  pendingOperators: string[]
}

export interface SpSettingsBody {
  revision: string
  targetGroup: string
  selectedOperators: string[]
  acknowledgedOperators: string[]
}

export interface SpPreviewMonth {
  month: string
  incomingRows: number
  existingRows: number
}

export interface SpSampleRow {
  sourceRow: number
  month: string
  sequence: string
  sku: string
  asin: string
  parentAsin: string
  shop: string
  site: string
  operatorName: string
  operatorGroup: string
}

export interface SpPreview {
  revision: string
  targetGroup: string
  fileName: string
  sheets: string[]
  sheetName: string
  headerRow: number
  columns: SpColumn[]
  mapping: SpMapping
  missingFields: string[]
  totalRows: number
  retainedRows: number
  filteredRows: number
  months: SpPreviewMonth[]
  discoveredOperators: string[]
  newOperators: string[]
  sampleRows: SpSampleRow[]
  errors: string[]
}

/** Inputs of a preview / import request. Undefined sheet / header / mapping lets the server detect them. */
export interface SpImportInput {
  file: File
  sheetName?: string
  headerRow?: number
  mapping?: SpMapping
}

export type SpImportMode = 'reject' | 'replace' | 'append'

export interface SpImportResult {
  revision: string
  importId: string
  months: string[]
  importedRows: number
  filteredRows: number
  newOperators: string[]
}

export interface SpMonth {
  month: string
  rowCount: number
}

export interface SpMonths {
  revision: string
  targetGroup: string
  months: SpMonth[]
}

export type SpPreviousStatus = 'matched' | 'missing' | 'conflict'

export interface SpRow {
  rowId: string
  importId: string
  sourceRow: number | null
  month: string
  sequence: string
  sku: string
  asin: string
  parentAsin: string
  shop: string
  site: string
  operatorName: string
  operatorGroup: string
  previousOperator: string | null
  previousStatus: SpPreviousStatus
  previousCandidates: string[]
  skuConflict: boolean
  asinConflict: boolean
}

export interface SpImportRef {
  importId: string
  fileName: string
  rowCount: number
}

export interface SpRows {
  revision: string
  targetGroup: string
  month: string
  previousMonth: string | null
  rows: SpRow[]
  imports: SpImportRef[]
  totalRows: number
}

export interface SpRowDetail {
  revision: string
  row: SpRow
  columns: SpColumn[]
  mapping: SpMapping
  cells: string[]
}

export interface SpAssignResult {
  revision: string
  changedRows: number
}

export interface SpDeleteRowsResult {
  revision: string
  deletedRows: number
}

export interface SpRowWriteResult {
  revision: string
  rowId: string
  month: string
}

export interface SpExportFile {
  blob: Blob
  filename: string | null
  contentType: string | null
}
