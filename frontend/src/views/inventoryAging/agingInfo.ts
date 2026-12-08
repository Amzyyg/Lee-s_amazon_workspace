// Snapshot metadata + data-quality summary shown behind the single exclamation icon next to the page title.
// Pure: it only restates what the response says (publication time, row count, scope, completeness, every warning and the
// row-level quality counts). It never changes a figure; metric-level Incomplete/Unavailable states stay on the tiles.
import { t } from '../../i18n'
import type { AgingCompleteness, AgingResponse } from '../../types/inventoryAging'
import { formatCount, formatTimestamp } from '../../utils/format'
import { warningText } from './agingModel'

export interface AgingInfoWarning { code: string; text: string }

export interface AgingInfoModel {
  /** Orange icon: a quality warning exists or the snapshot is partial. */
  warn: boolean
  completeness: AgingCompleteness
  completenessLabel: string
  /** Completeness explanation; null for a complete snapshot. */
  completenessDetail: string | null
  asOfText: string
  rowCountText: string
  scopeText: string
  warnings: AgingInfoWarning[]
  /** Exact quality row counts, always listed (0 included) so a mismatch count is never hidden. */
  quality: { label: string; value: string }[]
  notes: string[]
}

const COMPLETENESS_LABEL: Record<AgingCompleteness, () => string> = {
  complete: () => t('provenance.complete'),
  partial: () => t('provenance.partial'),
  unavailable: () => t('provenance.unavailable'),
  empty: () => t('aging.completeness.empty'),
}

const COMPLETENESS_DETAIL: Record<AgingCompleteness, () => string | null> = {
  complete: () => null,
  partial: () => `${t('aging.partial.title')}: ${t('aging.partial.detail')}`,
  unavailable: () => t('aging.unavailable.detail'),
  empty: () => t('aging.empty.detail'),
}

export function buildAgingInfo(response: AgingResponse): AgingInfoModel {
  const warnings = response.warnings.map((code) => ({ code, text: warningText(code, response.quality) }))
  const echo = response.queryEcho
  return {
    warn: response.completeness === 'partial' || warnings.length > 0,
    completeness: response.completeness,
    completenessLabel: COMPLETENESS_LABEL[response.completeness](),
    completenessDetail: COMPLETENESS_DETAIL[response.completeness](),
    asOfText: response.asOf === null ? t('provenance.asOfUnknown') : (formatTimestamp(response.asOf) ?? response.asOf),
    rowCountText: formatCount(response.rowCount) ?? String(response.rowCount),
    scopeText: `${echo.shop === 'all' ? t('aging.shop.all') : echo.shop} · ${echo.region === 'all' ? t('aging.region.all') : echo.region}`,
    warnings,
    quality: [
      { label: t('aging.info.mismatchRows'), value: formatCount(response.quality.ageBalanceMismatchRows) ?? String(response.quality.ageBalanceMismatchRows) },
      { label: t('aging.info.missingSkuRows'), value: formatCount(response.quality.missingSkuRows) ?? String(response.quality.missingSkuRows) },
    ],
    notes: [t('aging.about.scope'), t('aging.about.value'), t('aging.about.buckets'), t('aging.about.ratio'), t('aging.about.sku')],
  }
}
