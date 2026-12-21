import type { BaPalette, BaTone } from './baColors'
import type { EChartsCoreOption } from 'echarts/core'

export interface BaKpiItem {
  key?: string
  label: string
  value: string | number | null | undefined
  sub?: string
  tone?: 'pos' | 'warn' | 'neg'
  statusWord?: string
  selected?: boolean
  clickable?: boolean
  onClick?: () => void
}

export interface BaActionItem {
  key?: string
  tone?: BaTone
  tag?: string
  money?: string
  title: string
  detail?: string
  cta?: string
  onAction?: () => void
}

export interface BaTableColumn<T = Record<string, unknown>> {
  key: string
  label: string
  align?: 'left' | 'center' | 'right'
  sortable?: boolean
  wrapCard?: boolean
  format?: (value: unknown, row: T) => string
}

export interface BaSortState {
  key: string
  dir: 'asc' | 'desc'
}

export type BaChartOptionInput =
  | EChartsCoreOption
  | ((palette: BaPalette, isNarrow: boolean) => EChartsCoreOption)
