export const currencies = ['original', 'CNY', 'EUR', 'GBP', 'USD']
export const presets = ['last7', 'last14', 'last30', 'last60', 'monthToDate', 'lastMonth', 'custom']
export const addDays = (iso, offset) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + offset); return d.toISOString().slice(0, 10) }
export function today(offset = 0) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date())
  const get = key => parts.find(part => part.type === key).value
  return addDays(`${get('year')}-${get('month')}-${get('day')}`, offset)
}
export function range(preset, includeToday, now = today()) {
  const end = includeToday ? now : addDays(now, -1)
  const days = { last7: 7, last14: 14, last30: 30, last60: 60 }[preset]
  if (days) return { startDate: addDays(end, 1 - days), endDate: end }
  if (preset === 'lastMonth') { const last = addDays(`${now.slice(0, 7)}-01`, -1); return { startDate: `${last.slice(0, 7)}-01`, endDate: last } }
  return { startDate: `${end.slice(0, 7)}-01`, endDate: end }
}
export const defaults = () => ({ preset: 'last30', ...range('last30', false), includeToday: false, displayCurrency: 'CNY', siteIds: [] })
export function decode(search) {
  const p = new URLSearchParams(search), d = defaults()
  const preset = presets.includes(p.get('preset')) ? p.get('preset') : d.preset
  const includeToday = p.get('today') === '1'
  const resolved = preset === 'custom' ? d : range(preset, includeToday)
  return { preset, startDate: p.get('from') ?? resolved.startDate, endDate: p.get('to') ?? resolved.endDate, includeToday, displayCurrency: currencies.includes(p.get('cur')) ? p.get('cur') : d.displayCurrency, siteIds: [...new Set((p.get('sites') || '').split(',').map(s => s.trim()).filter(Boolean))] }
}
export function encode(query) {
  return new URLSearchParams({ preset: query.preset, from: query.startDate, to: query.endDate, today: query.includeToday ? '1' : '0', cur: query.displayCurrency, sites: query.siteIds.join(',') }).toString()
}
export function validate(query, now = today()) {
  const iso = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s
  if (!iso(query.startDate) || !iso(query.endDate)) return '请输入有效的起止日期'
  if (query.startDate > query.endDate) return '起始日不能晚于结束日'
  if (query.endDate > now) return '不允许查询未来日期'
  if (!query.includeToday && query.endDate >= now) return '包含今天须明确勾选“含今日”'
  if ((Date.parse(query.endDate) - Date.parse(query.startDate)) / 86400000 + 1 > 366) return '查询最多366天'
  if (query.siteIds.length > 100) return '最多选择100个站点'
  return ''
}
