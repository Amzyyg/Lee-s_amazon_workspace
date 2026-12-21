// Display-only category label normalizer: strips leading ERP ASCII code prefixes
// containing at least one hyphen (e.g. "L-21-GF鼓风机" -> "鼓风机", "4-工具品类" -> "工具品类",
// "AZ01-其他" -> "其他", "D-D-灯类" -> "灯类", "P-P-手动工具" -> "手动工具").
// Never used for filters, keys, API params or sorting.
const LEADING_CATEGORY_CODE = /^(?:[A-Za-z0-9]+-)+[A-Za-z0-9]*\s*/

export function categoryDisplayName(raw: string): string {
  const match = LEADING_CATEGORY_CODE.exec(raw)
  if (match === null) return raw
  const stripped = raw.slice(match[0].length)
  return stripped.trim().length > 0 ? stripped : raw
}
