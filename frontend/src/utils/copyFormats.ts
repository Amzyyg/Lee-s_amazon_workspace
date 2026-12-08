// Copy payload formats (AC-ADV-39, AC-SHP-04). Copies actual values; never reformats them.
import type { SelectionItem } from '../types/advertising'

function tsvCell(value: string | null): string {
  if (value === null) return ''
  if (/[\t\n\r"]/.test(value)) return `"${value.replace(/"/g, '""')}"`
  return value
}

export function buildTsv(header: readonly string[], rows: ReadonlyArray<ReadonlyArray<string | null>>): string {
  return [header.join('\t'), ...rows.map((row) => row.map(tsvCell).join('\t'))].join('\n')
}

export const SELECTION_TSV_HEADER: readonly string[] = ['text', 'itemKey', 'targetId', 'campaignId', 'adGroupId', 'sourceFamily', 'origin']

export function buildSelectionTsv(items: readonly SelectionItem[]): string {
  return buildTsv(
    SELECTION_TSV_HEADER,
    items.map((item) => [item.text, item.itemKey, item.targetId, item.campaignId, item.adGroupId, item.sourceFamily, item.origin]),
  )
}

export function buildSelectionText(items: readonly SelectionItem[]): string {
  return items.map((item) => item.text).join('\n')
}
